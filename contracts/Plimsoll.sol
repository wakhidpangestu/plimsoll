// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SealedTokens} from "./SealedTokens.sol";

/// @dev The wrapper overload that takes a handle instead of a client input.
interface IUnwrapHandle {
    function unwrap(address from, address to, euint64 amount) external returns (bytes32 unwrapRequestId);
}

/// @title Plimsoll: market maker token loans with private terms and a public limit
/// @notice A project lends its token to a trading desk. The tokens stay here. The desk can only move them to
/// venues fixed in the offer, and only within an encrypted quota over any rolling window. The quota can never exceed a
/// public ceiling, so holders know the worst case without seeing the terms.
/// @dev No owner, no upgrade path, no fee. Every encrypted condition is resolved with FHE.select, never a revert.
contract Plimsoll is ZamaBscConfig, ReentrancyGuard {
    enum Status {
        None,
        Offered,
        Active,
        Closed,
        Cancelled
    }

    enum VenueKind {
        None,
        Confidential,
        Erc20
    }

    struct Loan {
        // Public terms, fixed when the offer is made.
        address token;
        address project;
        address desk;
        uint64 ceiling;
        uint32 windowSec;
        uint32 termSec;
        // Public state.
        Status status;
        bool paused;
        bool overLimitProven;
        bool returnProven;
        uint64 startedAt;
        uint64 lastSlot;
        uint64 cleanThrough;
        // Encrypted terms and state.
        euint64 principal;
        euint64 quota;
        euint64 stock;
        euint64 usedInWindow;
        euint64 released;
        euint64 returned;
        ebool stopped;
        ebool stoppedAtSlotStart;
    }

    struct Terms {
        address token;
        address desk;
        uint64 ceiling;
        uint32 windowSec;
        uint32 termSec;
    }

    /// @param account Where tokens may go: a desk wallet, an exchange deposit address, a pool.
    /// @param erc20 True pays out the plain ERC-20, which most venues need. The unwrap makes that amount public.
    struct Venue {
        address account;
        bool erc20;
    }

    struct Proof {
        bytes32 handle;
        uint64 slot;
    }

    /// @dev A window is six slots. The last seven slots are counted, so no period as long as a window can see more than
    /// the quota, wherever it starts. Tokens stop counting one window to one window and a slot after they left.
    uint64 public constant SLOTS = 6;
    uint64 private constant COUNTED = SLOTS + 1;
    uint32 public constant MIN_WINDOW = 10 minutes;
    uint32 public constant MAX_WINDOW = 7 days;
    uint32 public constant MAX_TERM = 730 days;
    uint256 public constant MAX_VENUES = 8;
    uint256 public constant MAX_READERS = 3;

    /// @notice The only place loan tokens may come from. See `SealedTokens` for why.
    SealedTokens public immutable TOKENS;

    uint256 public loanCount;

    mapping(uint256 id => Loan) private _loans;
    mapping(uint256 id => Venue[]) private _venues;
    mapping(uint256 id => mapping(address account => VenueKind)) public venueKind;
    mapping(uint256 id => euint64[COUNTED]) private _slots;
    mapping(uint256 id => address[]) private _readers;
    mapping(uint256 id => Proof) private _conductProof;
    mapping(uint256 id => bytes32 handle) private _returnProof;
    mapping(uint256 id => bytes32 returnedHandle) private _returnProofFor;

    event Offered(uint256 indexed id, address indexed project, address indexed desk, address token, uint64 ceiling);
    event Cancelled(uint256 indexed id);
    event Accepted(uint256 indexed id, uint64 startedAt);
    event Released(uint256 indexed id, address indexed venue, uint64 slot, bytes32 amountHandle, bool erc20);
    event Returned(uint256 indexed id, bytes32 amountHandle);
    event Paused(uint256 indexed id, bool paused);
    event Closed(uint256 indexed id, bytes32 amountHandle);
    event ReaderAdded(uint256 indexed id, address indexed reader);
    event ReaderRemoved(uint256 indexed id, address indexed reader);
    event ConductRequested(uint256 indexed id, uint64 throughSlot, bytes32 handle);
    event ConductProven(uint256 indexed id, uint64 throughSlot, bool withinTerms);
    event ReturnRequested(uint256 indexed id, bytes32 handle);
    event ReturnProven(uint256 indexed id, bool returnedInFull);

    error BadTerms();
    error UnknownToken();
    error WrongStatus();
    error NotProject();
    error NotDesk();
    error LoanPaused();
    error LoanEnded();
    error VenueNotApproved();
    error TooEarly();
    error NothingToProve();
    error BadReader();

    modifier onlyProject(uint256 id) {
        if (msg.sender != _loans[id].project) revert NotProject();
        _;
    }

    modifier onlyDesk(uint256 id) {
        if (msg.sender != _loans[id].desk) revert NotDesk();
        _;
    }

    constructor(SealedTokens tokens) {
        TOKENS = tokens;
    }

    // ------------------------------------------------------------------ offer

    /// @notice Lock tokens and offer them to a desk. The project must first make this contract its operator.
    /// @param extPrincipal Encrypted amount to lend. The loan is credited with what the token really moved.
    /// @param extQuota Encrypted most the desk may take in any window. Clamped to the public ceiling.
    function offer(
        Terms calldata t,
        Venue[] calldata venues,
        externalEuint64 extPrincipal,
        externalEuint64 extQuota,
        bytes calldata inputProof
    ) external nonReentrant returns (uint256 id) {
        if (!TOKENS.isSealed(t.token)) revert UnknownToken();
        if (t.desk == address(0) || t.desk == msg.sender || t.ceiling == 0) revert BadTerms();
        if (t.windowSec < MIN_WINDOW || t.windowSec > MAX_WINDOW || t.windowSec % SLOTS != 0) revert BadTerms();
        if (t.termSec < t.windowSec || t.termSec > MAX_TERM) revert BadTerms();
        if (venues.length == 0 || venues.length > MAX_VENUES) revert BadTerms();

        id = ++loanCount;
        for (uint256 i = 0; i < venues.length; ++i) {
            address v = venues[i].account;
            if (v == address(0) || v == address(this) || v == t.token || venueKind[id][v] != VenueKind.None) revert BadTerms();
            venueKind[id][v] = venues[i].erc20 ? VenueKind.Erc20 : VenueKind.Confidential;
            _venues[id].push(venues[i]);
        }

        Loan storage l = _loans[id];
        l.token = t.token;
        l.project = msg.sender;
        l.desk = t.desk;
        l.ceiling = t.ceiling;
        l.windowSec = t.windowSec;
        l.termSec = t.termSec;
        l.status = Status.Offered;

        euint64 asked = FHE.fromExternal(extPrincipal, inputProof);
        euint64 quota = FHE.min(FHE.fromExternal(extQuota, inputProof), t.ceiling);
        FHE.allowTransient(asked, t.token);
        euint64 moved = IERC7984(t.token).confidentialTransferFrom(msg.sender, address(this), asked);

        euint64 zero = FHE.asEuint64(0);
        l.principal = _share(id, moved);
        l.stock = moved;
        l.quota = _share(id, quota);
        l.usedInWindow = _share(id, zero);
        l.released = zero;
        l.returned = zero;
        l.stopped = _share(id, FHE.asEbool(false));
        l.stoppedAtSlotStart = l.stopped;

        emit Offered(id, msg.sender, t.desk, t.token, t.ceiling);
    }

    /// @notice Take back an offer the desk has not accepted.
    function cancel(uint256 id) external nonReentrant onlyProject(id) {
        Loan storage l = _loans[id];
        if (l.status != Status.Offered) revert WrongStatus();
        l.status = Status.Cancelled;
        _payOutStock(id, l);
        emit Cancelled(id);
    }

    /// @notice The desk can decrypt the principal and the quota before it accepts. Terms cannot change after the offer.
    function accept(uint256 id) external onlyDesk(id) {
        Loan storage l = _loans[id];
        if (l.status != Status.Offered) revert WrongStatus();
        l.status = Status.Active;
        l.startedAt = uint64(block.timestamp);
        emit Accepted(id, l.startedAt);
    }

    // --------------------------------------------------------------- run

    /// @notice Move tokens to an approved venue. Within quota and stock the amount moves. Otherwise an encrypted zero
    /// moves, and a request over the quota also stops the loan for good. The transaction looks the same either way.
    function release(uint256 id, address venue, externalEuint64 extAmount, bytes calldata inputProof)
        external
        nonReentrant
        onlyDesk(id)
        returns (bytes32 amountHandle)
    {
        Loan storage l = _loans[id];
        if (l.status != Status.Active) revert WrongStatus();
        if (l.paused) revert LoanPaused();
        if (block.timestamp >= maturityOf(id)) revert LoanEnded();
        VenueKind kind = venueKind[id][venue];
        if (kind == VenueKind.None) revert VenueNotApproved();
        _roll(id, l);

        euint64 amount = FHE.fromExternal(extAmount, inputProof);
        // usedInWindow never exceeds quota, so this cannot wrap.
        ebool withinQuota = FHE.le(amount, FHE.sub(l.quota, l.usedInWindow));
        ebool ok = FHE.and(FHE.and(withinQuota, FHE.le(amount, l.stock)), FHE.not(l.stopped));
        euint64 toSend = FHE.select(ok, amount, FHE.asEuint64(0));

        FHE.allowTransient(toSend, l.token);
        euint64 moved = kind == VenueKind.Erc20
            ? euint64.wrap(IUnwrapHandle(l.token).unwrap(address(this), venue, toSend))
            : IERC7984(l.token).confidentialTransfer(venue, toSend);

        l.stopped = _share(id, FHE.or(l.stopped, FHE.not(withinQuota)));
        l.usedInWindow = _share(id, FHE.add(l.usedInWindow, moved));
        euint64 inSlot = _slots[id][l.lastSlot % COUNTED];
        if (FHE.isInitialized(inSlot)) {
            inSlot = FHE.add(inSlot, moved);
            FHE.allowThis(inSlot);
        } else {
            inSlot = moved;
        }
        _slots[id][l.lastSlot % COUNTED] = inSlot;
        l.stock = _share(id, FHE.sub(l.stock, moved));
        l.released = _share(id, FHE.add(l.released, moved));
        _share(id, moved);

        amountHandle = euint64.unwrap(moved);
        emit Released(id, venue, l.lastSlot, amountHandle, kind == VenueKind.Erc20);
    }

    /// @notice Bring tokens back. While the loan runs they refill the stock. After it closes they go to the project.
    /// Never takes more than the desk still owes. The desk must first make this contract its operator.
    function giveBack(uint256 id, externalEuint64 extAmount, bytes calldata inputProof) external nonReentrant onlyDesk(id) {
        Loan storage l = _loans[id];
        bool active = l.status == Status.Active;
        if (!active && l.status != Status.Closed) revert WrongStatus();

        euint64 amount = FHE.min(FHE.fromExternal(extAmount, inputProof), FHE.sub(l.released, l.returned));
        FHE.allowTransient(amount, l.token);
        euint64 moved = IERC7984(l.token).confidentialTransferFrom(msg.sender, active ? address(this) : l.project, amount);

        l.returned = _share(id, FHE.add(l.returned, moved));
        if (active) l.stock = _share(id, FHE.add(l.stock, moved));
        _share(id, moved);
        emit Returned(id, euint64.unwrap(moved));
    }

    /// @notice Emergency brake for the project. Public on purpose. It does not extend the term.
    function setPaused(uint256 id, bool paused) external onlyProject(id) {
        Loan storage l = _loans[id];
        if (l.status != Status.Active) revert WrongStatus();
        l.paused = paused;
        emit Paused(id, paused);
    }

    /// @notice Send what is left in the vault to the project. Anyone can call it once the term is over. Earlier, only
    /// the desk can, or the project after an over-limit request has been proven in public.
    function close(uint256 id) external nonReentrant {
        Loan storage l = _loans[id];
        if (l.status != Status.Active) revert WrongStatus();
        bool early = msg.sender == l.desk || (msg.sender == l.project && l.overLimitProven);
        if (block.timestamp < maturityOf(id) && !early) revert TooEarly();
        // No release can follow, so the conduct proof may now cover every slot including this one.
        l.status = Status.Closed;
        l.lastSlot = slotOf(id) + 1;
        l.stoppedAtSlotStart = l.stopped;
        euint64 moved = _share(id, _payOutStock(id, l));
        emit Closed(id, euint64.unwrap(moved));
    }

    // ------------------------------------------------------------ selective disclosure

    /// @notice Let an exchange or an auditor decrypt the terms and the running totals of this loan.
    function addReader(uint256 id, address reader) external onlyProject(id) {
        Loan storage l = _loans[id];
        address[] storage rs = _readers[id];
        if (reader == address(0) || reader == l.desk || reader == l.project || rs.length >= MAX_READERS) revert BadReader();
        for (uint256 i = 0; i < rs.length; ++i) if (rs[i] == reader) revert BadReader();
        rs.push(reader);

        FHE.allow(l.principal, reader);
        FHE.allow(l.quota, reader);
        FHE.allow(l.stock, reader);
        FHE.allow(l.usedInWindow, reader);
        FHE.allow(l.released, reader);
        FHE.allow(l.returned, reader);
        FHE.allow(l.stopped, reader);
        emit ReaderAdded(id, reader);
    }

    /// @notice Stops access to later values. Values the reader could already decrypt stay readable to it.
    function removeReader(uint256 id, address reader) external onlyProject(id) {
        address[] storage rs = _readers[id];
        for (uint256 i = 0; i < rs.length; ++i) {
            if (rs[i] == reader) {
                rs[i] = rs[rs.length - 1];
                rs.pop();
                emit ReaderRemoved(id, reader);
                return;
            }
        }
        revert BadReader();
    }

    // ------------------------------------------------------------------ public proofs

    /// @notice Ask for one public bit: did the desk ever request more than its quota, up to the last finished slot?
    /// Anyone can ask. The current slot is never included, so the answer cannot be used to probe the quota live.
    function requestConduct(uint256 id) external {
        Loan storage l = _loans[id];
        if (l.status != Status.Active && l.status != Status.Closed) revert WrongStatus();
        if (l.status == Status.Active) _roll(id, l);
        uint64 through = l.lastSlot;
        if (through <= l.cleanThrough || through == _conductProof[id].slot || l.overLimitProven) revert NothingToProve();
        bytes32 handle = ebool.unwrap(FHE.makePubliclyDecryptable(l.stoppedAtSlotStart));
        _conductProof[id] = Proof(handle, through);
        emit ConductRequested(id, through, handle);
    }

    /// @notice Record the answer. The value is accepted only with a KMS signature over the handle stored above.
    function proveConduct(uint256 id, bool overLimit, bytes calldata decryptionProof) external {
        Proof memory p = _conductProof[id];
        if (p.handle == bytes32(0)) revert NothingToProve();
        _checkBit(p.handle, overLimit, decryptionProof);
        delete _conductProof[id];
        Loan storage l = _loans[id];
        if (overLimit) l.overLimitProven = true;
        else l.cleanThrough = p.slot;
        emit ConductProven(id, p.slot, !overLimit);
    }

    /// @notice After the loan closes, ask for one public bit: has the desk returned everything it took?
    function requestReturnProof(uint256 id) external {
        Loan storage l = _loans[id];
        if (l.status != Status.Closed) revert WrongStatus();
        // A pending answer stays valid until the desk returns more, so nobody can replace it to block the proof.
        bytes32 current = euint64.unwrap(l.returned);
        if (l.returnProven || _returnProofFor[id] == current) revert NothingToProve();
        _returnProofFor[id] = current;
        ebool full = FHE.eq(l.released, l.returned);
        FHE.allowThis(full);
        bytes32 handle = ebool.unwrap(FHE.makePubliclyDecryptable(full));
        _returnProof[id] = handle;
        emit ReturnRequested(id, handle);
    }

    function proveReturn(uint256 id, bool returnedInFull, bytes calldata decryptionProof) external {
        bytes32 handle = _returnProof[id];
        if (handle == bytes32(0)) revert NothingToProve();
        _checkBit(handle, returnedInFull, decryptionProof);
        delete _returnProof[id];
        if (returnedInFull) _loans[id].returnProven = true;
        emit ReturnProven(id, returnedInFull);
    }

    // --------------------------------------------------------------------------- views

    function loanOf(uint256 id) external view returns (Loan memory) {
        return _loans[id];
    }

    function venuesOf(uint256 id) external view returns (Venue[] memory) {
        return _venues[id];
    }

    function readersOf(uint256 id) external view returns (address[] memory) {
        return _readers[id];
    }

    function pendingProofs(uint256 id) external view returns (bytes32 conduct, uint64 throughSlot, bytes32 fullReturn) {
        return (_conductProof[id].handle, _conductProof[id].slot, _returnProof[id]);
    }

    function maturityOf(uint256 id) public view returns (uint256) {
        Loan storage l = _loans[id];
        return l.startedAt == 0 ? 0 : uint256(l.startedAt) + l.termSec;
    }

    /// @notice Slots are counted from the moment the desk accepted, starting at 0. Each is a sixth of the window.
    function slotOf(uint256 id) public view returns (uint64) {
        Loan storage l = _loans[id];
        if (l.startedAt == 0) return 0;
        return uint64((block.timestamp - l.startedAt) / (l.windowSec / SLOTS));
    }

    // ------------------------------------------------------------------- internals

    /// @dev Enter the current slot: forget what left the window, and snapshot the stop flag for the proof.
    function _roll(uint256 id, Loan storage l) private {
        uint64 s = slotOf(id);
        uint64 last = l.lastSlot;
        if (s == last) return;
        l.lastSlot = s;
        l.stoppedAtSlotStart = l.stopped;

        euint64[COUNTED] storage slots = _slots[id];
        euint64 used = l.usedInWindow;
        bool changed;
        // After COUNTED steps every slot has been visited once and the sum is back to zero.
        uint64 steps = s - last < COUNTED ? s - last : COUNTED;
        for (uint64 k = 1; k <= steps; ++k) {
            uint256 i = (last + k) % COUNTED;
            euint64 old = slots[i];
            if (!FHE.isInitialized(old)) continue;
            used = FHE.sub(used, old);
            slots[i] = euint64.wrap(0);
            changed = true;
        }
        if (changed) l.usedInWindow = _share(id, used);
    }

    function _payOutStock(uint256 id, Loan storage l) private returns (euint64 moved) {
        euint64 stock = l.stock;
        l.stock = _share(id, FHE.asEuint64(0));
        FHE.allowTransient(stock, l.token);
        moved = IERC7984(l.token).confidentialTransfer(l.project, stock);
    }

    function _checkBit(bytes32 handle, bool value, bytes calldata decryptionProof) private {
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = handle;
        FHE.checkSignatures(handles, abi.encode(value), decryptionProof);
    }

    function _share(uint256 id, euint64 v) private returns (euint64) {
        Loan storage l = _loans[id];
        FHE.allowThis(v);
        FHE.allow(v, l.project);
        FHE.allow(v, l.desk);
        address[] storage rs = _readers[id];
        for (uint256 i = 0; i < rs.length; ++i) FHE.allow(v, rs[i]);
        return v;
    }

    function _share(uint256 id, ebool v) private returns (ebool) {
        Loan storage l = _loans[id];
        FHE.allowThis(v);
        FHE.allow(v, l.project);
        FHE.allow(v, l.desk);
        address[] storage rs = _readers[id];
        for (uint256 i = 0; i < rs.length; ++i) FHE.allow(v, rs[i]);
        return v;
    }
}

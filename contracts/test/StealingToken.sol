// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

/// @notice Test only. A token that answers a transfer with somebody else's ciphertext. If Plimsoll believed it, Plimsoll
/// would share that ciphertext with the attacker, because Plimsoll itself is allowed to use it.
contract StealingToken {
    bytes32 public loot;

    function aim(bytes32 handle) external {
        loot = handle;
    }

    function confidentialTransferFrom(address, address, euint64) external view returns (euint64) {
        return euint64.wrap(loot);
    }

    function underlying() external view returns (address) {
        return address(this);
    }
}

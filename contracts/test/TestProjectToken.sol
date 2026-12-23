// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Testnet only. A plain ERC-20 with an open faucet, standing in for a project's token. No value.
contract TestProjectToken is ERC20 {
    uint256 public constant FAUCET = 5_000_000 ether;

    constructor() ERC20("Plimsoll Demo Token", "DEMO") {
        _mint(msg.sender, 1_000_000_000 ether);
    }

    function faucet() external {
        _mint(msg.sender, FAUCET);
    }
}

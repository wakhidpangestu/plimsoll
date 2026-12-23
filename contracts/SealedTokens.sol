// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {ConfidentialProjectToken} from "./ConfidentialProjectToken.sol";

/// @title SealedTokens: one confidential wrapper for each ERC-20
/// @notice Anyone can create the sealed version of any ERC-20, once. Nobody owns it and nobody can change it.
/// @dev Plimsoll accepts only tokens made here. A foreign ERC-7984 could answer a transfer with a ciphertext that
/// belongs to another loan, and Plimsoll would then share that ciphertext with the people of the wrong loan.
contract SealedTokens {
    mapping(address erc20 => address) public sealedOf;
    mapping(address token => bool) public isSealed;

    event Created(address indexed erc20, address indexed token);

    error NotAToken();
    error AlreadyCreated();

    function create(IERC20Metadata erc20) external returns (address token) {
        if (address(erc20).code.length == 0) revert NotAToken();
        if (sealedOf[address(erc20)] != address(0)) revert AlreadyCreated();
        token = address(
            new ConfidentialProjectToken(
                IERC20(address(erc20)),
                string.concat("Sealed ", erc20.name()),
                string.concat("s", erc20.symbol())
            )
        );
        // `name` and `symbol` are foreign code. If they came back here, the second entry must not win.
        if (sealedOf[address(erc20)] != address(0)) revert AlreadyCreated();
        sealedOf[address(erc20)] = token;
        isSealed[token] = true;
        emit Created(address(erc20), token);
    }
}

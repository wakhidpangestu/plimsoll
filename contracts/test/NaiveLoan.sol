// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Test only. The same rule as Plimsoll with everything in plain sight, to show what a public quota gives away.
contract NaiveLoan {
    IERC20 public immutable token;
    address public immutable desk;
    uint256 public immutable quota;
    uint256 public immutable windowSec;
    uint256 public immutable startedAt;
    mapping(uint256 window => uint256) public used;

    constructor(IERC20 token_, address desk_, uint256 quota_, uint256 windowSec_) {
        token = token_;
        desk = desk_;
        quota = quota_;
        windowSec = windowSec_;
        startedAt = block.timestamp;
    }

    function release(address venue, uint256 amount) external {
        require(msg.sender == desk, "desk");
        uint256 w = (block.timestamp - startedAt) / windowSec;
        used[w] += amount;
        require(used[w] <= quota, "over quota");
        token.transfer(venue, amount);
    }
}

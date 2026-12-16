export const RELAX = 1,
  WORK = 2,
  APPLY = 3,
  RAISE = 4,
  GIG = 5,
  ENROLL = 6,
  CLASS = 7,
  BUY = 8,
  PAY_RENT = 9,
  EXTEND = 10,
  PAY_ARREARS = 11,
  MOVE = 12,
  DEPOSIT = 13,
  WITHDRAW = 14,
  TRADE_BUY = 15,
  TRADE_SELL = 16,
  QUIT = 17,
  BORROW = 18,
  REPAY = 19,
  SCRATCH = 20,
  PAWN = 21,
  REDEEM = 22,
  BUY_USED = 23,
  LAST_ACTION = 23;

/** Hours each action costs (`HOURS.enter` to walk in the door). */
export const HOURS = {
  enter: 2,
  work: 6,
  class: 6,
  relax: 6,
  apply: 4,
  raise: 4,
  gig: 6,
  /** One order at Neobank's trading desk, so trades are a choice with a cost in time, not a free loop. */
  trade: 1,
} as const;
/** Paid hours per shift: 6 on the clock, 8 on the payslip. */
export const PAID_HOURS = 8;
/** The most a player can prepay in rent weeks. */
export const MAX_PREPAID = 12;

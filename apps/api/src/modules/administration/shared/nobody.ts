/**
 * The actor of an audit row that no person's act wrote. Said in full, for a row that names no actor takes the
 * one of the request it is written within: an operator who ran a scheduled task by hand, or whoever in HR
 * applied the exit that an event tells of.
 */
export const NOBODY = { userId: null, ip: null, userAgent: null };

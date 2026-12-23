// The route prefixes of ATM's crew screens — the ONE list the manifest mounts them from and the
// branch-links refiner leaves alone (docs/12-planning/atm-crew-lists.md CL-1).
//
// The owner, 2026-12-22: «أكتوبر لوحده». On every other /atm route an October employee is read as a
// Mohandessin one (`atm.branchLinks`); on these they are in October, with October's own crew board.
// Mounted from here, a crew route cannot be added and still answer October as Mohandessin.
export const ATM_CREW_ROUTES = {
  board: '/atm/crew-board',
  roles: '/atm/crew-roles',
  standing: '/atm/standing-crew',
  lists: '/atm/crew-lists',
  mine: '/atm/my-crew',
} as const;

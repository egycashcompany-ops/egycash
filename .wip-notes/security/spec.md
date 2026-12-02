# Owner 2026-12-02 — real data committed to the PUBLIC repositories (NO VALUES IN THIS FILE, EVER)

Owner's words: «ايه اللى مخليك تحط الداتا زى بيانات السواقيين ومحافظ الالكترونية والحاجات دى فى الrepo
ازاى الحاجات دى مش المفروض تيجى من الداتا بيز وتكون سكيور راجع الداتا وشوف الحاجات اللى انت عاملها
pubic دى وعدلها وقولى لاقيت ايه كنت انت عامله غلط غيرهم»

Facts: egycashcompany-ops/egycash and egycashcompany-ops/fleet are PUBLIC (no forks). apps/api/assets holds
go-live data: fuel cards (numbers + PINs + balances), card photos named by card number, drivers' data and
phones, licence photos, IT mobile lines (phones, SIM serials, accounts), inventory holders, bank branches.

Answers (AskUserQuestion):
- Make private: «لا خلى الجديد بس» → only egycash private. I CANNOT change repo settings (proxy 403) →
  told the owner the steps; he must do it himself. fleet stays public (his choice).
- History purge: «أيوه امسحهم من كل النسخ (اقتراحي) بس اكيد هيبقوا موجودين ف الداتا بيز صح» → approved,
  AFTER (1) proving each item is in the production DB, (2) removing from the tree, (3) telling him exactly
  what will be purged and getting a final OK.
- Told him: change every fuel card PIN with the fuel companies.

Audit workflow: run wf_45db07e1-f06 (task wiqzf9kd0), read-only.

## Production DB check (read-only, counts only) 2026-12-02
- fleet_go_live_runs: all 31 keys done (incl. every file-reading step); it_go_live_runs 11 finished; operations 4 finished.
- fleet_fuel_cards 426 (406 with image in Files, 311 with PIN, 0 with image.thumb → thumbs served from repo assets at runtime → P0 needed)
- fleet_vehicles 227; fleet_driver_profiles 316; fleet_odometer_logs 24,179; fleet_maintenance_visits 2,291;
  fleet_violations 2,234; fleet_accidents 413; it_mobile_lines 394; it_assets 676; operations_bank_branches 1,731.
Audit: scratchpad/security/audit.json + plan.md (wf_45db07e1-f06).

## Owner answers 2026-12-02 (AskUserQuestion, 4 questions) — all «اقتراحي»
- Thumbnails: move into the DB (Files) FIRST, then remove the files (P0 before PR-1).
- ID-card signature: template without signature; the signature stored protected, drawn only for an ID-card print holder; until done cards print unsigned.
- Fuel card PINs: encrypt in the DB (sealed like the ATM register secrets), shown only on «عرض» to a holder, every reveal audited; values unchanged.
- Fleet repo (stays public): remove the server key, copies, archives, DB address (owner OK).
Told the owner to do himself: make egycash private; change all fuel PINs (better reissue the 406 photographed cards); change super-admin + HR passwords and keep two-step login on; SIM-swap lock on company lines.

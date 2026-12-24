<!-- GENERATED FILE — do not edit by hand.
     Source: packages/contracts/src/permissions/ (single source of truth, ADR-004).
     Regenerate: npm run gen:permission-matrix -->

# Permission Matrix — generated catalog

Machine-derived from `packages/contracts`. The narrative matrix lives in
[permission-matrix.md](permission-matrix.md); this file is the code-accurate inventory
synced to the DB registry at boot (Review R18).

| Resource | Module | view | create | edit | delete | export | print | approve | reject | Special actions |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|---|
| `activeUser` | platform | ● |  |  |  |  |  |  |  |  |
| `activityLog` | platform | ● |  |  |  |  |  |  |  |  |
| `application` | platform | ● | ● | ● | ● |  |  |  |  |  |
| `applicationCategory` | platform | ● | ● | ● | ● |  |  |  |  |  |
| `approval` | platform |  |  |  |  |  |  |  |  | `approval.configure`, `approval.override` |
| `auditLog` | platform | ● |  |  |  | ● |  |  |  |  |
| `branch` | platform | ● | ● | ● | ● |  |  |  |  | `branch.changeCode` |
| `costCenter` | platform | ● | ● | ● | ● |  |  |  |  | `costCenter.assign` |
| `delegation` | platform |  |  |  |  |  |  |  |  | `delegation.manage` |
| `department` | platform | ● | ● | ● | ● |  |  |  |  |  |
| `file` | platform | ● | ● | ● | ● |  |  |  |  | `file.download`, `file.purge` ⚠️ break-glass |
| `fileCategory` | platform |  |  |  |  |  |  |  |  | `fileCategory.manage` |
| `jobTitle` | platform | ● | ● | ● | ● |  |  |  |  | `jobTitle.manageReporting` |
| `notificationTemplate` | platform | ● | ● | ● | ● |  |  |  |  | `notificationTemplate.test` |
| `organization` | platform | ● |  | ● |  |  |  |  |  |  |
| `permission` | platform | ● |  |  |  |  |  |  |  |  |
| `role` | platform | ● | ● | ● | ● |  |  |  |  | `role.assign` |
| `scheduledTask` | platform | ● |  |  |  |  |  |  |  | `scheduledTask.manage` |
| `section` | platform | ● | ● | ● | ● |  |  |  |  |  |
| `setting` | platform | ● |  | ● |  |  |  |  |  |  |
| `softwareStack` | platform | ● |  |  |  |  |  |  |  | `softwareStack.check` |
| `user` | platform | ● | ● | ● | ● | ● |  |  |  | `user.resetPassword`, `user.manageSessions` ⚠️ break-glass, `user.setupLink` ⚠️ break-glass |

Total permissions: **72**

// The realtime topic registry (ADR-029): every entity type the audit trail records, mapped to
// the ONE view permission that gates knowing the entity changed.
//
// Why a registry and not convention: the broadcast decision is an authorization decision. A
// signal that "a payroll run changed" is itself information, so each topic's room is joined only
// by callers holding the same permission that guards the entity's screen. An entity missing from
// both maps below fails `realtime-registry.spec.ts` — forgetting to classify a NEW audited
// entity breaks CI, it does not silently ship a screen that never updates (or worse, one that
// broadcasts to everyone).
//
// The keys mirror `entityRef` exactly: `<moduleId>.<entityType>`.

export interface RealtimeTopicDef {
  /** Holding this permission (at any scope) is the condition for joining the topic's rooms. */
  permission: string;
}

export const REALTIME_TOPICS: Readonly<Record<string, RealtimeTopicDef>> = {
  // ── ATM ────────────────────────────────────────────────────────────────────
  'atm.machine': { permission: 'atmMachine.view' },
  'atm.refLabel': { permission: 'atmMachine.view' },
  // The bank catalog (DEC-35): a bank added, renamed or archived refreshes the pickers, the
  // register, the report and the map legend. The machine view key, as for the labels beside it.
  'atm.bank': { permission: 'atmMachine.view' },
  'atm.replenishment': { permission: 'atmReplenishment.view' },
  'atm.maintenance': { permission: 'atmMaintenance.view' },
  'atm.mailTicket': { permission: 'atmMailTicket.view' },
  // The Efficiency register: an entry's writes (and its reveal/export audits, which do not
  // broadcast) refresh the register screen for whoever may read it.
  'atm.registerEntry': { permission: 'atmRegister.view' },
  // The machine map (docs/12-planning/atm-map-zones.md §6.7): a zone save and a pin write refresh
  // the map for whoever may see it. Branch-scoped viewers do not join topic rooms (GM-6); the zone
  // set's revision check is their guard, and their screens refetch.
  'atm.mapZone': { permission: 'atmMap.view' },
  'atm.machineLocation': { permission: 'atmMap.view' },
  // Settlements & Review → Preparation → Control & Supplies (docs/12-planning/
  // atm-settlements-phase1.md §6.11): each entity follows the key that reads its page.
  'atm.cassetteLayout': { permission: 'atmCassetteLayout.view' },
  'atm.standardLoad': { permission: 'atmCassetteLayout.view' },
  'atm.settlementPlan': { permission: 'atmSettlementPlan.view' },
  'atm.planLine': { permission: 'atmSettlementPlan.view' },
  'atm.linePreparation': { permission: 'atmPreparation.view' },
  'atm.dispatchRoute': { permission: 'atmControl.view' },
  'atm.routeAssignment': { permission: 'atmControl.view' },
  // Day signals (DS-26): no audit row of their own; each carries the plan's branch.
  'atm.preparationDay': { permission: 'atmPreparation.view' },
  'atm.controlDay': { permission: 'atmControl.view' },
  // /atm/settings' mailbox card: a save refreshes the card for whoever administers it. The branch
  // links are a platform setting and are audited — and signalled — as `platform.setting`.
  'atm.mailboxConfig': { permission: 'atmSettings.manage' },
  // The crew board (docs/12-planning/atm-crew-board.md §11.3, X-13, DA-20): a plan save audits each
  // row and a role save its role — both read on the board's key; and after either, the branch
  // signal `atm.crewBoard`, which carries the branch so branch-scoped desks hear it too. Its one
  // audit row is a day's going out to its crew (§25).
  'atm.crewAssignment': { permission: 'atmCrew.view' },
  'atm.crewRole': { permission: 'atmCrew.view' },
  // «اسم الشهرة» (§27) is audited as its own record, and said again WITH the branch, for the branch's
  // desks: this topic, and not `atm.crewBoard`, is what makes a page read the leader list again.
  'atm.crewNickname': { permission: 'atmCrew.view' },
  'atm.crewBoard': { permission: 'atmCrew.view' },
  // «الطاقم الثابت للصراف الآلي» (docs/12-planning/atm-crew-board.md §22.10.4, SC-17): a standing save
  // audits each row on the board's key, then sends the branch signal `atm.crewBoard` (no date).
  'atm.standingCrew': { permission: 'atmCrew.view' },
  // «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §5.2): a write audits what it changed on the
  // page's key, then sends each branch it touches `atm.crewLists` for the page and `atm.crewBoard` for
  // the boards that draw the lists.
  'atm.crewSector': { permission: 'atmCrewLists.view' },
  'atm.crewLine': { permission: 'atmCrewLists.view' },
  'atm.crewType': { permission: 'atmCrewLists.view' },
  'atm.crewLists': { permission: 'atmCrewLists.view' },

  // ── Gold ───────────────────────────────────────────────────────────────────
  'gold.bar': { permission: 'goldBar.view' },
  'gold.vault': { permission: 'goldVault.view' },
  'gold.floor': { permission: 'goldVault.view' },
  'gold.transfer': { permission: 'goldTransfer.view' },
  'gold.receivingReceipt': { permission: 'goldReceiving.view' },
  'gold.deliveryReceipt': { permission: 'goldDelivery.view' },
  'gold.keyHandover': { permission: 'goldKey.view' },
  'gold.company': { permission: 'goldCompany.view' },
  'gold.representative': { permission: 'goldRepresentative.view' },
  'gold.portalAccount': { permission: 'goldPortalAccount.view' },

  // ── Operations ─────────────────────────────────────────────────────────────
  'operations.day': { permission: 'operationsCrew.view' },
  'operations.shipment': { permission: 'operationsShipment.view' },
  'operations.shipmentAssignment': { permission: 'operationsShipment.view' },
  'operations.crewAssignment': { permission: 'operationsCrew.view' },
  'operations.crewRequirements': { permission: 'operationsCrew.view' },
  'operations.standingCrew': { permission: 'operationsCrew.view' },
  'operations.vaultCustody': { permission: 'operationsVault.view' },
  'operations.area': { permission: 'operationsCatalog.manage' },
  'operations.bank': { permission: 'operationsCatalog.manage' },
  'operations.bankBranch': { permission: 'operationsCatalog.manage' },
  'operations.currency': { permission: 'operationsCatalog.manage' },
  // «أنواع التشغيل» (Round 20) — a catalog of the same reference screen, on the same grant as its
  // siblings; the crew board reads the list on open and on its own save.
  'operations.shiftType': { permission: 'operationsCatalog.manage' },

  // ── HR ─────────────────────────────────────────────────────────────────────
  'hr.employee': { permission: 'employee.view' },
  'hr.employeeFile': { permission: 'employeeFile.view' },
  // «استعلام عن أشخاص»: a note written on a person refreshes the list and their page.
  'hr.inquiryNote': { permission: 'inquiry.view' },
  'hr.employeeLoan': { permission: 'employeeLoan.view' },
  'hr.employeeLoanAttachment': { permission: 'employeeLoan.view' },
  'hr.employeeActionAttachment': { permission: 'employee.view' },
  // The national-ID card images carried over from the applicant at hire, shown on the profile's
  // Personal tab. `employee.view` is the key the read route itself enforces, so the room matches
  // exactly who may fetch them — the images are personal data and the panel is the only screen
  // that refreshes on them.
  'hr.employeeNationalIdCard': { permission: 'employee.view' },
  // The employee's personal photo, on the profile header. Same reasoning as the card above:
  // `employee.view` is what `GET /hr/employees/:id/photo` enforces, so the room is exactly who may
  // fetch it. The employee's own copy refreshes from the write's response, not from a room.
  'hr.employeePhoto': { permission: 'employee.view' },
  // «إعدادات الكارنيه»: the ID card's signer and its private signature. `employee.editPersonal` is
  // what both routes enforce (reading at any scope), so the room is exactly who may fetch them —
  // and an open card panel learns that a signature was uploaded, replaced or removed.
  'hr.idCardSettings': { permission: 'employee.editPersonal' },
  'hr.idCardSignature': { permission: 'employee.editPersonal' },
  // Compensation is the canonical sensitive case: even the fact that a pay item changed is
  // gated behind the compensation permission, not plain employee.view.
  'hr.employeePayItem': { permission: 'employee.viewCompensation' },
  // P-HR-TRN. The catalogue is configuration, so it follows the key that administers it; a session
  // is the operational record several people work at once, so it follows the read permission.
  'hr.trainingCourse': { permission: 'trainingCourse.manage' },
  'hr.trainingSession': { permission: 'trainingSession.view' },
  // A nomination and a seat are both about a PERSON, so both follow the key that reads them.
  'hr.trainingNomination': { permission: 'trainingNomination.view' },
  'hr.trainingEnrollment': { permission: 'trainingNomination.view' },
  'hr.trainingRecord': { permission: 'trainingRecord.view' },
  // P-HR-PRF §6 — the existing bus, reused. A cycle changes state under people who are looking at
  // it (opening writes several hundred rows, and the count on screen is the receipt), and a review
  // is an operational row several people work at once. Each follows the key that READS it, which
  // for the review is the one that gates a named person.
  'hr.performanceCycle': { permission: 'performanceCycle.view' },
  'hr.performanceReview': { permission: 'performanceReview.view' },
  // P3. A goal follows its own read key: it is about a person, and the group that reads goals is
  // the group that reads the person's review — but the keys stay separate so ADR-017 finer scopes
  // can diverge later without a migration.
  'hr.performanceGoal': { permission: 'performanceGoal.view' },
  // P-HR-MED. Follows its own key and nothing else (D3) — the realtime layer must not be the one
  // place a clinical change announces itself to a wider audience than may read it.
  'hr.medicalProfile': { permission: 'medicalRecord.view' },
  'hr.medicalEvent': { permission: 'medicalRecord.view' },
  'hr.medicalInsurance': { permission: 'medicalInsurance.view' },
  'hr.contract': { permission: 'contract.view' },
  'hr.contractBranding': { permission: 'contractTemplate.manage' },
  // A29 — «بيانات الشركة في أوراق التعيين»: a save refreshes the card and any open preview.
  'hr.hiringPaperSettings': { permission: 'contractTemplate.manage' },
  'hr.contractTemplate': { permission: 'contractTemplate.manage' },
  'hr.insuranceJobTitle': { permission: 'insuranceJobTitle.manage' },
  'hr.contractType': { permission: 'contractType.manage' },
  'hr.costCenterAssignment': { permission: 'costCenter.view' },
  'hr.attendanceDay': { permission: 'attendance.view' },
  'hr.attendanceDays': { permission: 'attendance.view' },
  'hr.attendancePeriod': { permission: 'attendance.view' },
  'hr.attendancePunch': { permission: 'attendance.view' },
  'hr.attendancePunchBatch': { permission: 'attendance.view' },
  'hr.attendanceRegularization': { permission: 'attendance.view' },
  // A decision is read by whoever may read the day it decides, so it carries the same key.
  'hr.attendanceDayDecision': { permission: 'attendance.view' },
  'hr.attendanceShift': { permission: 'attendance.view' },
  'hr.attendanceShiftAssignment': { permission: 'attendance.view' },
  // D13 — the phone check-in's two audited HR entities, each on the read key of its own screen:
  // an area drawn, edited, paused or removed refreshes «مناطق الحضور»; a phone registered by its
  // owner or removed by HR refreshes «موبايلات الحضور». (A refused attempt is not audited — the
  // review list refetches on its own reads.)
  'hr.attendanceArea': { permission: 'attendanceArea.view' },
  'hr.attendanceMobileDevice': { permission: 'attendanceMobileDevice.view' },
  // «مسؤولو المواقف»: a group written, changed or deleted refreshes the settings tab for whoever may
  // edit it — the one key that opens that tab (design §4.1).
  'hr.attendanceStatusOfficerGroup': { permission: 'attendance.manageStatusOfficers' },
  'hr.holiday': { permission: 'workCalendar.manage' },
  'hr.leaveRequest': { permission: 'leave.view' },
  'hr.leaveType': { permission: 'leave.manageTypes' },
  // «البديل في الإجازات»: a department's choice refreshes the settings tab.
  'hr.leaveSubstituteDepartment': { permission: 'leave.manageSubstitutes' },
  'hr.payItem': { permission: 'payItem.view' },
  'hr.payrollRun': { permission: 'payrollRun.view' },
  'hr.payrollAdjustment': { permission: 'payrollAdjustment.view' },
  'hr.payrollAdjustmentAttachment': { permission: 'payrollAdjustment.view' },
  'hr.payrollReportDefinition': { permission: 'payrollReport.view' },
  'hr.payslip': { permission: 'payrollRun.view' },
  'hr.announcement': { permission: 'announcement.view' },
  'hr.notificationRule': { permission: 'notificationRule.view' },
  'hr.applicant': { permission: 'applicant.view' },
  'hr.applicantSource': { permission: 'applicantSource.manage' },
  // The old applicants' sheet landing: every list that marks «applied before» may change.
  'hr.pastApplication': { permission: 'applicant.view' },
  'hr.recruitmentForm': { permission: 'recruitmentForm.manage' },
  'hr.screening': { permission: 'screening.view' },
  'hr.interview': { permission: 'interview.view' },
  'hr.interviewStage': { permission: 'interviewStage.manage' },
  'hr.evaluation': { permission: 'evaluation.view' },
  'hr.evaluationBatch': { permission: 'evaluation.view' },
  'hr.evaluationPhase': { permission: 'evaluationPhase.manage' },
  'hr.jobOffer': { permission: 'jobOffer.view' },
  // P-HR-REQ — knowing a requisition moved is knowing somebody asked to hire, and who approved
  // it; the room is joined by the same key that opens its screen.
  'hr.jobRequisition': { permission: 'jobRequisition.view' },
  // P-HR-APP — a portal account being opened is an audited HR act, so it must be classified here
  // like every other. Staff who administer the portal are the audience; the candidate is not on
  // this bus at all.
  'hr.applicantPortalAccount': { permission: 'applicant.view' },
  // P-HR-APP §5 — the documents a CANDIDATE hands in, and the catalogue of what is asked for.
  // The audience on this bus is the staff who review them: a reviewer with the queue open should
  // see a new upload arrive without reloading. The candidate is not on this bus at all — their
  // own screen refreshes from their own action, and putting them on it would mean an external
  // account holding a socket into an HR room.
  'hr.applicantDocuments': { permission: 'applicantDocument.view' },
  'hr.applicantDocumentType': { permission: 'applicantDocumentType.manage' },
  'hr.hiringDocuments': { permission: 'hiringDocuments.view' },
  'hr.hiringDocumentType': { permission: 'hiringDocumentType.manage' },

  // ── Fleet ──────────────────────────────────────────────────────────────────
  'fleet.vehicle': { permission: 'fleetVehicle.view' },
  'fleet.vehicleType': { permission: 'fleetVehicle.view' },
  'fleet.catalogItem': { permission: 'fleetCatalog.manage' },
  'fleet.driverProfile': { permission: 'fleetDriver.view' },
  'fleet.driverUnavailability': { permission: 'fleetAvailability.view' },
  'fleet.driverExtra': { permission: 'fleetDriverExtra.view' },
  'fleet.dutyAssignment': { permission: 'fleetRoster.view' },
  'fleet.fixedCrew': { permission: 'fleetRoster.view' },
  'fleet.maintenanceVisit': { permission: 'fleetMaintenance.view' },
  'fleet.odometerLog': { permission: 'fleetOdometer.view' },
  'fleet.accident': { permission: 'fleetAccident.view' },
  'fleet.violation': { permission: 'fleetViolation.view' },
  'fleet.violationGrievance': { permission: 'fleetViolation.view' },
  // «حدد السائق» (B3): the naming is audited as `fleet.violation` (organization room); this branch
  // signal (no audit row of its own) tells the car's branch's namers to refetch — a row someone
  // else named leaves their list.
  'fleet.violationNaming': { permission: 'fleetViolation.nameDriver' },
  'fleet.vehicleLicensing': { permission: 'fleetLicensing.view' },
  'fleet.notice': { permission: 'fleetNotice.view' },
  // A notice's two scans are Files rows owned by `fleetNotice`; a form's set-up is its own row.
  'fleet.fleetNotice': { permission: 'fleetNotice.view' },
  'fleet.noticeSettings': { permission: 'fleetNotice.view' },
  'fleet.licenseExpense': { permission: 'fleetLicenseExpense.view' },
  'fleet.licenseExpenseSettings': { permission: 'fleetLicenseExpense.view' },
  // A supply contract, its deliveries and its attachments (Files rows owned by `vehicleContract`)
  // are one row of «عقود توريد السيارات», read under that screen's own grant.
  'fleet.vehicleContract': { permission: 'fleetVehicleContract.view' },
  'fleet.dealershipInvoice': { permission: 'fleetDealership.view' },
  'fleet.fuelCard': { permission: 'fleetFuelCard.view' },
  // 6d — a card photo's thumbnail is a Files row owned by `fuelCardThumb`; it is what every reader
  // of the cards sees (the full photo, PIN sticker and all, is `fleetFuelCard.reveal`), so it rides
  // the cards' own view grant.
  'fleet.fuelCardThumb': { permission: 'fleetFuelCard.view' },
  'fleet.receipt': { permission: 'fleetReceipt.view' },
  // «المذكرات», «سجل العهدة» and «إعداد المذكرات» are tabs of the custody screen: whoever may see
  // it refreshes when a memo, a fund operation or the papers' names change.
  'fleet.custodyMemo': { permission: 'fleetCustody.view' },
  'fleet.custodyOperation': { permission: 'fleetCustody.view' },
  'fleet.custodyPaperSettings': { permission: 'fleetCustody.view' },

  // ── IT ─────────────────────────────────────────────────────────────────────
  'it.asset': { permission: 'itAsset.view' },
  // FR-18 — a receipt names who signed for which assets: exactly what the custody register shows.
  'it.custodyReceipt': { permission: 'itAsset.view' },
  // FR-19 — the mobile lines, on their own read grant (2026-11-17): a line and its acknowledgment
  // are shown to exactly whoever may read the lines screen.
  'it.mobileLine': { permission: 'itMobileLine.view' },
  'it.mobileLineReceipt': { permission: 'itMobileLine.view' },
  // FR-20 — the consumables, on their own read grant too: a store's item, its stock and the memo
  // an employee signs are shown to exactly whoever may read the stores.
  'it.consumable': { permission: 'itConsumable.view' },
  'it.consumableMemo': { permission: 'itConsumable.view' },
  'it.catalogItem': { permission: 'itCatalog.manage' },
  // «المواقع» — each branch's places, managed on the catalogs page under the catalogs' own grant.
  // Its writes also signal WITH the place's branch (location.service.ts), so a branch-scoped
  // manager's room hears of them; the pickers that only read the names refetch on their own.
  'it.location': { permission: 'itCatalog.manage' },
  'it.license': { permission: 'itLicense.view' },
  'it.maintenanceOrder': { permission: 'itMaintenance.view' },
  'it.maintenancePlan': { permission: 'itMaintenancePlan.manage' },
  'it.softwareProduct': { permission: 'itSoftware.view' },
  'it.softwareInstallation': { permission: 'itSoftware.view' },
  'it.sparePart': { permission: 'itSparePart.view' },
  'it.ticket': { permission: 'itTicket.view' },
  'it.ticketPriority': { permission: 'itCatalog.manage' },
  'it.vendor': { permission: 'itVendor.view' },
  // FR-21 — the vehicle checks dashboard («الـ Dashboard … هتبقي عند الـ IT»): a report filed, a
  // photo added and a report deleted each refresh it for whoever may read the reports. Their audit
  // rows announce themselves with no branch — the organization-wide room only — so the service
  // also sends one `update` WITH the report's branch (`signalVehicleCheck`), which reaches a
  // branch-scoped reader's room too. The form's own grant reads nothing back, so its reporters are
  // not in the room.
  'it.vehicleCheck': { permission: 'itVehicleCheck.view' },

  // ── Administrative Affairs ─────────────────────────────────────────────────
  // Items, units and item categories (docs/12-planning/administration-module-design-integration.md
  // §9.2), organization-wide data whose signals name no branch. Units and categories sit on the
  // wider of their two read keys, `administrationItem.view`, because every item screen shows them;
  // a holder of the catalog key alone refreshes the catalogs screen on navigation (§9.7).
  'administration.item': { permission: 'administrationItem.view' },
  'administration.catalogItem': { permission: 'administrationItem.view' },
  'administration.itemCategory': { permission: 'administrationItem.view' },
  // Warehouses (§9.2), branch records: every act also sends one `update` WITH the warehouse's
  // branch (`signalWarehouse`), so a branch-scoped reader's room hears it, not only the
  // organization-wide one the audit row reaches.
  'administration.warehouse': { permission: 'administrationWarehouse.view' },
  // Suppliers (§9.2), organization-wide as the items are; a paper's link is an `update` on its
  // supplier (§11.4).
  'administration.supplier': { permission: 'administrationSupplier.view' },
  // The procurement policy (P3 plan §10), one record for the whole company: its bands' save and its
  // signatories' both signal it, so a second open policy page reads them again.
  'administration.procurementPolicy': { permission: 'administrationProcurementPolicy.manage' },
  // Purchase requests (P2 plan §10.1), branch records: every act sends one `update` WITH the
  // request's branch (`signalPurchaseRequest`), so a department requester — whose `.view` joins
  // their branch's room (OD-16 A) — sees their draft and its decisions live. An approver who holds
  // `.approve` alone joins no room, and refreshes on navigation until PC-7.
  'administration.purchaseRequest': { permission: 'administrationPurchaseRequest.view' },
  // Requests for quotation (P3 plan §10), branch records: every act sends one `update` WITH the
  // buyer's branch (`signalRfq`), so a branch-scoped buyer's room hears it.
  'administration.rfq': { permission: 'administrationRfq.view' },
  // An RFQ's quotations (P3.4), under the RFQ's own key and WITH its branch (`signalQuotation`).
  'administration.quotation': { permission: 'administrationRfq.view' },
  // Purchase orders (P4 plan §10.1), branch records: every act sends one `update` WITH the buyer's
  // branch (`signalPurchaseOrder`), so a branch-scoped buyer's room hears it. An approver who holds
  // `.approve` alone joins no room, and refreshes on navigation until PC-7.
  'administration.purchaseOrder': { permission: 'administrationPurchaseOrder.view' },
  // What the stores hold (P5 plan §10.1), by branch: a posting that moved stock sends one `update` for
  // each branch it moved (`signalStock`), so a keeper's room hears it. No audit row names it: a
  // movement is the record itself.
  'administration.stock': { permission: 'administrationStock.view' },
  // Stock adjustments (P5 plan §10.1), by their stores' branches, as an order's.
  'administration.stockAdjustment': { permission: 'administrationStockAdjustment.view' },
  // Opening balances (P5 plan §10.1), read under the stock's own key and signalled by their stores'
  // branches too.
  'administration.openingBalance': { permission: 'administrationStock.view' },
  // Goods receipts (P5 plan §10.1), by their stores' branches, whoever bought the goods. An act that
  // changes what an order sent is still to bring signals each of its stores' branches here too
  // (`signalDeliveries`).
  'administration.goodsReceipt': { permission: 'administrationGoodsReceipt.view' },
  // Supplier returns (P5 plan §10.1), by their stores' branches, as their receipts.
  'administration.supplierReturn': { permission: 'administrationSupplierReturn.view' },
  // Material requests (P6 plan §10.1), by the branch of their requesters, which is their stores' too.
  'administration.materialRequest': { permission: 'administrationMaterialRequest.view' },
  // Stock issues (P6 plan §10.1), by their stores' branches. One drafted or posted signals its request too.
  'administration.stockIssue': { permission: 'administrationStockIssue.view' },
  // Stock returns (P6 plan §10.1), by their stores' branches.
  'administration.stockReturn': { permission: 'administrationStockReturn.view' },

  // ── Compliance and Risks ───────────────────────────────────────────────────
  // The files shelf (docs/12-planning/compliance-files-design.md §9): a folder's and a file's
  // writes refresh the responsible person's screens. Readers do not join — a signal names a folder
  // id, and a reader is told only of the folders shared with them; their page reads again on focus.
  'compliance.folder': { permission: 'complianceFile.manage' },
  'compliance.document': { permission: 'complianceFile.manage' },
  // A row of the negative lists, for the same reason: it names its folder.
  'compliance.listEntry': { permission: 'complianceFile.manage' },

  // ── Marketing and Contracts ────────────────────────────────────────────────
  // The whole company's records (docs/12-planning/marketing-module-design.md §8), so their signals
  // name no branch. Paper kinds sit on the lists' key, though a client's page shows them too: both
  // ready-made roles hold both keys, and a holder of the client's alone reads again on navigation.
  'marketing.client': { permission: 'marketingClient.view' },
  'marketing.service': { permission: 'marketingCatalog.view' },
  'marketing.area': { permission: 'marketingCatalog.view' },
  'marketing.paperKind': { permission: 'marketingCatalog.view' },
  'marketing.branchAreas': { permission: 'marketingCatalog.view' },
  // A price table has no topic: its save is written on its contract, or its annex.
  'marketing.contract': { permission: 'marketingContract.view' },
  'marketing.annex': { permission: 'marketingContract.view' },

  // ── Senior management ──────────────────────────────────────────────────────
  // The two registers and the notes (docs/12-planning/executive-module-design.md §6). The figures
  // have no entry: they are every module's own, and the screens read them again on a clock.
  'executive.executiveAppointment': { permission: 'executiveDiary.view' },
  'executive.executiveFollowUp': { permission: 'executiveDiary.view' },
  'executive.decision': { permission: 'executiveDecision.view' },

  // ── Security Administration ────────────────────────────────────────────────
  // «رخص السلاح» (SEC-3, ADR-042): a licence filed, corrected or withdrawn refreshes the register
  // for whoever may read it. Its audit row announces itself with no branch — the organization-wide
  // room only — so the service also sends one `update` WITH the licence's branch
  // (`signalLicence`), which reaches a branch-scoped reader's room too; a licence filed under no
  // branch reaches the organization-wide room alone. The three write keys read nothing back, so a
  // clerk who may file but not view joins no room.
  'security.weaponLicense': { permission: 'weaponLicense.view' },
  // «عهدة السلاح» (SEC-7): a weapon entered, handed over, taken back or withdrawn refreshes the
  // register for whoever may read it. `view` and not `handover`, for the reason the licence
  // register gives above: the room is for readers, and a clerk who may move a weapon but not read
  // the register joins nothing. `signalWeapon` sends the weapon's BRANCH, so a branch-scoped
  // reader hears only their own armoury; a weapon filed under no branch reaches the
  // organization-wide room alone.
  'security.weapon': { permission: 'weapon.view' },
  // «أوراق الترخيص» (SEC-2a): a letter produced adds a row to the log, and whoever is watching it
  // should see it without reloading. `view` and not `generate`: the room is for readers, and a
  // clerk who may produce a letter but not read the log joins nothing — the same split the weapon
  // register's keys take above.
  'security.licenceLetter': { permission: 'securityLicenceLetter.view' },
  // «رخص مزاولة المهنة» (SEC-2): a cycle opened, moved a step or corrected refreshes the register
  // for whoever may read it. `view` and not the write keys, for the reason the two above give.
  'security.professionalLicence': { permission: 'professionalLicence.view' },
  // «مستندات الموظف» (SEC-4): the papers are HR's and two clerks can have one guard's folder open
  // at once. A filing on another desk has to change what «ما الناقص» says here — a stale answer
  // sends somebody to scan a paper that is already on the file.
  'security.securityEmployeeDocument': { permission: 'employeeDocument.view' },
  // «نموذج الأقارب» (SEC-2b): the form's OWN key, never the employee register's — the topic is how
  // a change reaches a screen, and a topic gated on a wider key would tell a reader who holds that
  // wider key that this guard's family data just changed. The grant that opens the form is the
  // grant that hears about it.
  'security.securityLicenceRelatives': { permission: 'licenceRelatives.view' },
  // The gate logs (SEC-5). «من بالداخل الآن» is the question a guard asks most and the one most
  // likely to be open on a second screen at the same gate — a visitor logged out at one desk has
  // to come off the other's list at once, or two guards disagree about who is in the building.
  'security.securityVisitorVisit': { permission: 'visitorVisit.view' },
  'security.securityEquipmentMovement': { permission: 'equipmentMovement.view' },
  // «المواقف الأمنية» (SEC-5b): a supervisor watching the open list has to see an incident arrive,
  // which is the whole point of a log somebody is meant to act on.
  'security.securityIncident': { permission: 'securityIncident.view' },

  // ── Automation ─────────────────────────────────────────────────────────────
  'automation.workflow': { permission: 'workflow.view' },
  'automation.variable': { permission: 'variable.view' },
  'automation.credential': { permission: 'credential.view' },

  // ── Platform ───────────────────────────────────────────────────────────────
  'platform.user': { permission: 'user.view' },
  'platform.role': { permission: 'role.view' },
  'platform.organization': { permission: 'organization.view' },
  'platform.branch': { permission: 'organization.view' },
  'platform.department': { permission: 'organization.view' },
  // The catalogs are gated by the same key the units they define already use — no catalog-only
  // permission exists, deliberately (see `shared/org-catalog.http.ts`).
  'platform.departmentCatalog': { permission: 'organization.view' },
  'platform.sectionCatalog': { permission: 'organization.view' },
  'platform.section': { permission: 'organization.view' },
  'platform.costCenter': { permission: 'costCenter.view' },
  'platform.jobTitle': { permission: 'jobTitle.view' },
  'platform.application': { permission: 'application.view' },
  'platform.applicationCategory': { permission: 'applicationCategory.view' },
  'platform.applicationSection': { permission: 'application.view' },
  'platform.setting': { permission: 'setting.view' },
  // «الرسائل التلقائية» (/system/messaging): a save or a test refreshes the page for whoever may
  // read it — the system settings' own key, as the page's route is.
  'platform.messagingConfig': { permission: 'setting.view' },
  'platform.scheduledTask': { permission: 'scheduledTask.view' },
  // «البرمجيات والإصدارات» (/system/stack): a finished check refreshes the page for whoever may
  // read it. The signal carries no data — the page refetches under its own key.
  'platform.softwareStack': { permission: 'softwareStack.view' },
  'platform.notificationTemplate': { permission: 'notificationTemplate.view' },
  'platform.file': { permission: 'file.view' },
  'platform.fileCategory': { permission: 'fileCategory.manage' },
  'platform.approvalWorkflow': { permission: 'approval.configure' },
  'platform.auditLog': { permission: 'auditLog.view' },
  'platform.activityLog': { permission: 'activityLog.view' },
};

/**
 * Audited entities that deliberately have NO entity topic, each with the reason. They still
 * reach the audit stream — exclusion means "no dedicated screen reacts to this", never "hide it".
 */
export const REALTIME_EXCLUDED_ENTITIES: Readonly<Record<string, string>> = {
  // Notifications are a per-user channel: `notification:new` already reaches exactly the owner's
  // room, and a broadcast topic would tell everyone who is being notified about what.
  'platform.notification': 'per-user channel — user rooms already carry it',
  // Security signals are audit records about the audit stream itself; they surface on the audit
  // screen (via the audit stream), and broadcasting them as an entity topic adds nothing.
  'platform.security': 'audit-stream only — the audit screen is where alerts surface',
  // The scratch reference a National-ID photograph lands on in the seconds before the applicant
  // exists (`national-id-scan.files.ts`). Its route and its ADR-023 authorizer both enforce
  // `applicant.create`, so that is the key that gates knowing about it — but it gets no TOPIC,
  // for two reasons that both have to hold for a topic to earn its place. Nothing could arrive on
  // one: `publishAuditedChange` keys off an AUDIT entityRef, and the only row an upload writes is
  // `platform.file` — the owning ref travels in that row's `entity` field, not as its subject. And
  // nothing would be listening: no screen lists a scratch scan, so there is no query key to mark
  // stale. The images reach a screen seconds later as COPIES onto the applicant, where
  // `hr.applicant` is the topic that fires.
  'hr.applicantOcr':
    'a scratch pre-applicant scan — no screen lists one, and the images reach a screen as copies under the applicant’s own topic',
  // One kind of paper per grant, and a topic has one permission: no single one fits. The screen that
  // files a signed paper refreshes itself.
  'gold.signedPaper': 'filed under four different grants; the filing screen refetches itself',
  // An export is an artifact, not a record with a list screen to refresh.
  'hr.applicantExport': 'export artifact — no screen lists exports',
  'hr.employeeExport': 'export artifact — no screen lists exports',
  // «مقترح الإجازات السنوية»: read by its own employee, whose page the save refreshes, and by whoever
  // decides their leave, a relationship no key names. A topic on `leave.view` would reach HR's branch
  // and company readers, who read no proposals, and not the employee, whose `own` grant joins no room.
  'hr.leavePlan': 'its readers share no permission; both pages read it when they are opened',
  // «Fix every ID card photo»: one run at a time, whose window asks for its progress every few
  // seconds while it is open. No screen lists runs, and the cards it cuts reach their screens
  // under the applicant's own topic.
  'hr.cardAutoFixRun':
    'progress is polled by its own window — no screen lists runs, and each cut card refreshes under the applicant’s own topic',
  // AT-D1 ships the device registry as an API with no screen; the surface it belongs on is the
  // device HEALTH screen, and health is AT-D4. It will leave this map in the change that builds
  // that screen — the same discipline the page registry applies to its own two keys, and never
  // before. Excluded means «no screen reacts to it», not «hidden»: it still reaches the audit
  // stream like every other audited entity.
  'hr.attendanceDevice': 'no screen until AT-D4 builds device health',
  // AT-D3's enrolment map is the same shape and leaves at the same moment: it is administered
  // from the device screen, so it has no surface of its own to react.
  'hr.attendanceEnrollment': 'no screen until AT-D4 builds device health',
  // Task 2's two, excluded for the SAME reason and not a new one. The quarantine is read from the
  // device-health screen that AT-D4 will build, and the backfill's progress is polled over the
  // API by the branch relay — neither has a screen to refresh, so neither earns a topic. Both
  // leave this map in the change that builds a surface for them, never before.
  'hr.attendanceQuarantine': 'no screen until AT-D4 builds device health',
  'hr.attendanceBackfill': 'progress is polled over the API — no screen reacts to a backfill',
  // The status officers' morning notice points at the officer's worklist with this reference, the
  // way a notice names what it is about; nothing is audited under it. The days it counts move on
  // `hr.attendanceDayDecision` and `hr.leaveRequest`, whose rooms an officer does not join, so the
  // worklist polls instead (attendance-status-officers-design.md §6).
  'hr.attendanceStatusDecisions':
    'a notification reference to the status officer’s worklist — nothing is audited under it, and the officer joins no room; the page polls',
  // Two more references a notice names what it is about by, with nothing audited under them. A hire or a
  // probation told to a direct manager is read in the inbox; the reviews an evaluator has to write are on
  // «أدائي», whose list is under the reviews' own key and is read again when the page is opened.
  'hr.employeeNews': 'a notification reference with no page — nothing is audited under it',
  'hr.performanceReviewsToWrite':
    'a notification reference to the evaluator’s own list — nothing is audited under it; the page reads it when opened',
  // A late delivery's notice points a store's keeper at what is due of its purchase order; the order's own
  // topic is the one that moves, and a keeper may not open an order.
  'administration.deliveryDue':
    'what a late delivery’s notice opens: the lines due on that order, no record of its own',
  // The ATM crew plan's notices point at their reader's own card with this reference; nothing is
  // audited under it (the day's stamp is, on `atm.crewBoard`), and a crew member joins no board room:
  // the card refetches when the app is opened (docs/12-planning/atm-crew-board.md §25).
  'atm.myCrew':
    'a notification reference to the reader’s own card — nothing is audited under it, and a crew member joins no room; the card refetches',
  // A decision is audited on the CHAIN, whose id is «type:rung» and not a record anybody lists.
  // The screen that has to refresh is the request's own — a leave request, a regularization — and
  // that request's entity topic already fires from the same decision, because deciding writes the
  // request too. A second topic here would refresh nothing the first one did not.
  'platform.approval': 'the request’s own topic carries the decision',
  // One audit row per register import apply (DEC-15). The importing screen refetches itself, and
  // the entries the import wrote are not individually signalled.
  'atm.registerImport':
    'one audit row per import run (the attendance-import shape); the importing screen refetches itself and the entries it wrote are not individually signalled',
  // One audit row per batch call of the machine map (DM-15): the location sync and the short-link
  // resolution. A pinned point a batch replaces is audited on `atm.machineLocation` as well.
  'atm.mapLocationSync':
    'one audit row per batch call (the register-import shape); the calling screen refetches itself',
  'atm.mapLinkResolution':
    'one audit row per batch call (the register-import shape); the calling screen refetches itself',
  // One audit row per applied Full list import (docs/12-planning/atm-settlements-phase1.md §6.11).
  'atm.layoutImport':
    'one audit row per import run (the register-import shape); the importing screen refetches itself',
  // One audit row per «نقل البيانات» run of a linked source branch (/atm/settings, 2026-10-28). The
  // run itself signals each topic it touched once, with the target's branch; the card refetches.
  'atm.branchMove':
    'one audit row per branch-move run (the register-import shape); the run signals each affected topic once and the settings card refetches itself',
  // Audit rows of a legacy history run (/atm/settings, 2026-11-25) — one as it starts and one as it
  // ends, fails or is undone. The rows it copies are history (closed before the branch began working
  // in ECMS); the card refetches itself, and the done pages read them on their next load.
  'atm.legacyImport':
    'one audit row per legacy history run (the branch-move shape); the settings card refetches itself and the copied rows are read on the next load',
  // «شبكة أجهزة البصمة» (IT): a command, a copy between branches, a machine and a branch server
  // change on the branch servers' own schedule — each one reports every few seconds — and the
  // network's page and a machine's page poll the API on that rhythm already
  // (`fingerprint-fleet-api.ts`: the network every 5 seconds, a machine every 4). A topic would
  // refresh nothing the next poll does not.
  'it.fingerprintCommand':
    'polled — the fingerprint network pages refetch every few seconds, as the branch servers report',
  'it.fingerprintTransfer':
    'polled — the fingerprint network pages refetch every few seconds, as the branch servers report',
  'it.fingerprintMachine':
    'polled — the fingerprint network pages refetch every few seconds, as the branch servers report',
  'it.fingerprintServer':
    'polled — the fingerprint network pages refetch every few seconds, as the branch servers report',
  // The leavers check's two, excluded on the same ground and with a rhythm of their own. A REMOVAL
  // moves while a branch server works through it, and the page follows the queue every 2 seconds
  // while anything is open (15 when nothing is) and lays it over the rows it already holds — so a
  // topic would refresh nothing the next poll does not, and the CHECK itself is deliberately not
  // refreshed at all: a list that re-sorted itself under somebody ticking rows is the one way that
  // screen could delete the wrong person. The POLICY changes only when a person presses save, and
  // its own answer carries the new state back.
  'it.fingerprintRemoval':
    'polled — the leavers check follows its queue every 2 seconds while a removal is on its way',
  'it.fingerprintLeaverPolicy':
    'no list to refresh — the switch is read with the check and written back by its own save',
  // «مهمات الموظفين» (FR-23): rooms are per topic and branch, and the self-service readers — most of
  // a task's readers — join no room at `own`, so a topic would serve only the managers, who poll
  // anyway. The board and the task page read again every 30 seconds while visible
  // (it-employee-tasks-design.md §4, §7.5).
  'it.employeeTask': 'polled — the employee tasks pages read again every 30 seconds while visible',
};

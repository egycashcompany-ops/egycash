// Best-effort mapping from an Application/Category `icon` string to a shared glyph. The icon is a
// free-form field on the catalog entity, so unknown or empty names fall back to a neutral default —
// icons are presentation-only, the navigation content itself always comes from the API.
import { type ComponentType, type SVGProps } from 'react';
import {
  AlertIcon,
  AtmIcon,
  BadgeIcon,
  BellIcon,
  BoxIcon,
  CloseIcon,
  BriefcaseIcon,
  BuildingIcon,
  CalendarIcon,
  CartIcon,
  CashIcon,
  ChartIcon,
  ChatIcon,
  ClipboardIcon,
  CogIcon,
  ComplianceIcon,
  CornerDownIcon,
  EditIcon,
  FileIcon,
  FolderIcon,
  GaugeIcon,
  FingerprintIcon,
  GoldIcon,
  GridIcon,
  GuardIcon,
  HandshakeIcon,
  HistoryIcon,
  HomeIcon,
  InboxIcon,
  LayersIcon,
  LinkIcon,
  MonitorIcon,
  OfferIcon,
  PhoneIcon,
  PinIcon,
  QrIcon,
  ReceiptIcon,
  ReturnIcon,
  SearchIcon,
  ShieldIcon,
  SitemapIcon,
  TagIcon,
  TruckIcon,
  UploadIcon,
  UsersIcon,
  WarehouseIcon,
  WrenchIcon,
} from '../../shared/ui/icons';

export type NavIcon = ComponentType<SVGProps<SVGSVGElement>>;

const REGISTRY: Record<string, NavIcon> = {
  users: UsersIcon,
  building: BuildingIcon,
  branch: BuildingIcon,
  company: BuildingIcon,
  department: SitemapIcon,
  sitemap: SitemapIcon,
  section: LayersIcon,
  layers: LayersIcon,
  badge: BadgeIcon,
  position: BadgeIcon,
  tag: TagIcon,
  folder: FolderIcon,
  file: FileIcon,
  home: HomeIcon,
  clipboard: ClipboardIcon,
  chat: ChatIcon,
  offer: OfferIcon,
  inbox: InboxIcon,
  search: SearchIcon,
  link: LinkIcon,
  // Fleet (FW-1) — plus names the seed already used that previously fell back.
  truck: TruckIcon,
  vehicle: TruckIcon,
  gauge: GaugeIcon,
  fingerprint: FingerprintIcon,
  wrench: WrenchIcon,
  calendar: CalendarIcon,
  cog: CogIcon,
  settings: CogIcon,
  alert: AlertIcon,
  shield: ShieldIcon,
  // الطقم الثابت — the crew PINNED to a car, as against the day-by-day board beside it. Registered
  // with the row that names it: an unregistered name falls back to the neutral glyph silently,
  // which reads as a design choice rather than a missing entry.
  pin: PinIcon,
  // مخالفات السيارات — «خلى شاشة المخالفات x». The cross is what a mark against a car IS, and it
  // is the one glyph in the rail nobody has to be taught.
  x: CloseIcon,
  // إضافي السائقين — the days a driver worked an extra shift: a clock, the one glyph about time
  // worked that no Fleet row wears yet (the attendance row has the calendar).
  clock: HistoryIcon,
  // Department (category) tiles — categories resolve through this same registry.
  briefcase: BriefcaseIcon,
  monitor: MonitorIcon,
  // IT (ITW-1) — the scan surface; `monitor` and `folder` above already cover its other rows.
  qr: QrIcon,
  // مصروفات التراخيص — the department's memo of what licences cost: money written on paper.
  receipt: ReceiptIcon,
  // خطوط المحمول — the IT register of the company's SIM lines. Registered with the row that names
  // it: an unregistered name falls back to the neutral glyph silently, which looks chosen.
  phone: PhoneIcon,
  // P10 — the notification-templates row. Registered with the row that uses it: an unregistered
  // name falls back silently, which looks like a design choice rather than a missing entry.
  bell: BellIcon,
  // Scope B1 — the payroll reports row, registered beside the row that names it for the reason
  // stated above: an unregistered `chart` would fall back to the neutral glyph and look chosen.
  chart: ChartIcon,
  // ATM (module port) — the machines grid.
  grid: GridIcon,
  // Module tiles, one glyph per module and none shared: «عايز كل أيقونة تكون بتعبر عن اسم الإدارة».
  // Operations moves cash, the ATM module runs the machines, Gold Vault keeps bullion.
  cash: CashIcon,
  atm: AtmIcon,
  gold: GoldIcon,
  // Compliance and Risks, and Security Administration: the owner's own two pictures. They had the
  // shield and the badge, which draw the same shield with the same tick.
  compliance: ComplianceIcon,
  guard: GuardIcon,
  // Administrative Affairs (P1a.W), registered with the rows that name them: the box is the
  // module tile (OD-62.1 A) and its Items row, what the stores keep; the shed is its Warehouses row,
  // the trolley its Purchase orders (P4.W1), the pencil its Stock adjustments (P5.W1b), the arrow
  // back its Supplier returns (P5.W4a), the arrow up its Stock issues (P6.W3a), and the one that turns
  // at a corner its Stock returns (P6.W4a).
  box: BoxIcon,
  warehouse: WarehouseIcon,
  cart: CartIcon,
  edit: EditIcon,
  undo: ReturnIcon,
  upload: UploadIcon,
  corner: CornerDownIcon,
  // Marketing and Contracts (M1): its module tile.
  handshake: HandshakeIcon,
};

export const resolveNavIcon = (name: string | null | undefined, fallback: NavIcon): NavIcon => {
  if (name === null || name === undefined) return fallback;
  return REGISTRY[name.trim().toLowerCase()] ?? fallback;
};

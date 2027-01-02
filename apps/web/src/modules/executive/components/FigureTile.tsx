// One company figure as a tile — the shared `StatCard`, said the module's one way.
import { type ComponentType, type SVGProps } from 'react';
import {
  type CompanyFigureKey,
  type ExecutiveFigureDto,
  type ExecutiveFiguresDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { StatCard } from '../../../shared/ui/StatCard';
import {
  AlertIcon,
  AtmIcon,
  BadgeIcon,
  BoxIcon,
  CalendarIcon,
  CartIcon,
  CashIcon,
  ClipboardIcon,
  GoldIcon,
  InboxIcon,
  MonitorIcon,
  ShieldIcon,
  TruckIcon,
  UsersIcon,
  WrenchIcon,
} from '../../../shared/ui/icons';
import { branchNamer, figureView } from '../lib/figure-view';

const ICON: Record<CompanyFigureKey, ComponentType<SVGProps<SVGSVGElement>>> = {
  shipmentsDelivered: BoxIcon,
  shipmentsWithoutVehicle: AlertIcon,
  vaultShipments: InboxIcon,
  vaultHeld: CashIcon,
  atmReplenished: AtmIcon,
  atmMaintenanceDone: WrenchIcon,
  atmMaintenanceOpen: ClipboardIcon,
  atmMachines: AtmIcon,
  vehiclesAvailable: TruckIcon,
  vehicleLicencesDue: CalendarIcon,
  accidents: AlertIcon,
  trafficViolations: ClipboardIcon,
  attendance: UsersIcon,
  employees: UsersIcon,
  employeesOnLeave: CalendarIcon,
  requisitionsOpen: ClipboardIcon,
  incidentsOpen: AlertIcon,
  weaponLicencesDue: ShieldIcon,
  practisingLicencesDue: BadgeIcon,
  visitorsInside: UsersIcon,
  itTicketsOpen: WrenchIcon,
  itAssetsAssigned: UsersIcon,
  itAssetsInStock: InboxIcon,
  itAssetsUnderMaintenance: MonitorIcon,
  goldHeld: GoldIcon,
  goldBars: GoldIcon,
  goldReceived: InboxIcon,
  goldDelivered: TruckIcon,
  purchaseRequestsAwaiting: CalendarIcon,
  purchaseRequestsSourcing: BoxIcon,
  purchaseRequestsSubmitted: ClipboardIcon,
  purchaseOrdersAwaiting: CartIcon,
  stockAdjustmentsAwaiting: InboxIcon,
  materialRequestsAwaiting: ClipboardIcon,
  suppliersActive: UsersIcon,
};

const TONE = { ok: 'brand', warn: 'warning', critical: 'danger' } as const;

export const FigureTile = ({
  figureKey,
  dto,
  branchId,
  failed,
  onClick,
  active,
}: {
  figureKey: CompanyFigureKey;
  /** Undefined while the first read is on its way. */
  dto: ExecutiveFiguresDto | undefined;
  /** One branch's value; `''` for the company's. */
  branchId: string;
  /** The read failed: a dash, not a skeleton that never ends. */
  failed: boolean;
  onClick?: () => void;
  active?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const figure: ExecutiveFigureDto | undefined = dto?.figures.find((f) => f.key === figureKey);
  const view =
    dto === undefined || figure === undefined
      ? null
      : figureView(t, locale, figure, {
          branchId,
          period: dto.period,
          runningHour: dto.runningHour,
          nameOf: branchNamer(dto, locale),
        });
  return (
    <StatCard
      label={t(`executive.figure.${figureKey}`)}
      icon={ICON[figureKey]}
      tone={TONE[view?.level ?? 'ok']}
      loading={view === null && !failed}
      {...(view?.value === undefined ? {} : { value: view.value })}
      {...(view?.caption === undefined ? {} : { caption: view.caption })}
      {...(onClick === undefined ? {} : { onClick })}
      {...(active === undefined ? {} : { active })}
    />
  );
};

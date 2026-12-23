// The driver's licence scan: the cell in the registry table, the preview dialog, and the hook that
// turns authorized bytes into something an `<img>` can show. It mirrors the vehicle's component
// deliberately — same actions, same wording, same failure modes — because a user who has learned
// the vehicle registry should not have to learn a second idiom on the drivers registry.
//
// Why bytes and not a URL: the file is guarded (ADR-023), so the platform's signed URL requires a
// bearer token — and an `<img src>` sends none. The image is fetched through the authenticated
// endpoint and handed to the browser as an object URL.
import { useEffect, useState } from 'react';
import { type FleetDriverProfileDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { toast } from '../../../shared/ui/toast/toast-store';
import { EyeIcon, UploadIcon } from '../../../shared/ui/icons';
import { IMAGE_EMPTY_BOX, IMAGE_GROUP, actionTone } from './row-actions-look';
import { ArrowUpFromLineIcon, CloudUploadIcon, Trash2Icon } from './row-action-icons';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { fetchDriverLicenseImage } from '../api/fleet-api';
import { printLicenceRecord } from './vehicle-print';
import {
  useDeleteDriverLicenseImage,
  useRosterDay,
  useUploadDriverLicenceImageByEmployee,
  useUploadDriverLicenseImage,
  useVehicleTypes,
} from '../api/fleet-queries';
import { useEmployeeName, useEmployeeRecord } from './EmployeeName';
import { ZoomableImage } from './ZoomableImage';
import { vehicleTodayFrom, type VehicleToday } from './vehicle-today';
import { latinDate } from '../lib/fleet-figures';
import { useFleetFullEdit } from '../lib/use-fleet-full-edit';
import { inReach, type ReaderBranches } from '../lib/reader-branches';

/** What the file picker offers and what the server's category accepts — kept in step deliberately. */
export const DRIVER_LICENSE_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

/**
 * Load the driver's licence bytes as an object URL, revoking the previous one on every change.
 *
 * Keyed on `fileId` rather than the driver: replacing the image mints a new file, and that is
 * exactly when the browser must be told to stop showing the old one.
 */
export const useDriverLicenseImageUrl = (
  driverId: string,
  fileId: string | null,
): { url: string | null; loading: boolean; failed: boolean } => {
  const [state, setState] = useState<{ url: string | null; loading: boolean; failed: boolean }>({
    url: null,
    loading: false,
    failed: false,
  });

  useEffect(() => {
    if (fileId === null || driverId === '') {
      setState({ url: null, loading: false, failed: false });
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    setState({ url: null, loading: true, failed: false });
    void fetchDriverLicenseImage(driverId)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, loading: false, failed: false });
      })
      .catch(() => {
        if (!cancelled) setState({ url: null, loading: false, failed: true });
      });
    return () => {
      cancelled = true;
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
  }, [driverId, fileId]);

  return state;
};

/**
 * The delete confirmation, shared by the preview, the table cell and the edit dialog so every
 * route to "remove this scan" asks the same question and says the same thing about what is (and
 * is not) removed.
 */
export const DriverLicenseImageDeleteDialog = ({
  open,
  onClose,
  driver,
}: {
  open: boolean;
  onClose: () => void;
  driver: FleetDriverProfileDto | null;
}): JSX.Element => {
  const t = useT();
  const remove = useDeleteDriverLicenseImage();
  const { name } = useEmployeeName(driver?.employeeId ?? '');

  const confirm = async (): Promise<void> => {
    if (driver === null) return;
    await remove.mutateAsync(driver.id);
    toast.success(t('fleet.drivers.licenseImage.deleted'));
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('fleet.drivers.licenseImage.deleteTitle')}
      description={driver === null ? '' : `${name ?? ''} — ${driver.licenseNumber ?? '—'}`.trim()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => void confirm()}>
            {t('common.delete')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">
        {t('fleet.drivers.licenseImage.deleteBody')}
      </p>
    </Dialog>
  );
};

/**
 * The vehicle this driver is on TODAY, or null.
 *
 * A driver has no permanent vehicle: `fleet_duty_assignments` is keyed `(vehicleId, date)` and
 * FR-7 gives a driver one assignment per date, so "his vehicle" only means anything with a day
 * attached — and the day the preview cares about is today.
 *
 * No new endpoint: `GET /fleet/roster?date=` already returns both halves of the answer, and
 * `useRosterDay` is the hook the roster board itself uses. Reading it needs `fleetRoster.view`,
 * and a caller without that grant makes NO request at all — the hook is disabled by passing the
 * empty date, so there is no 403 to swallow and nothing to show. The vehicle line simply is not
 * there, which is also what happens on a day the driver is not rostered.
 */
const useVehicleToday = (employeeId: string, enabled: boolean): VehicleToday | null => {
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const allowed = enabled && employeeId !== '' && can('fleetRoster.view');
  // The SAME expression the roster board uses for "today" (`RosterPage`), deliberately: this is a
  // UTC date, so east of Greenwich the small hours still read as yesterday. Computing a local date
  // here instead would make the preview and the board disagree about which day is being shown,
  // which is worse than the shared skew — the day convention belongs to the roster, not to this
  // dialog, and it should be changed in one place if it is changed at all.
  const today = new Date().toISOString().slice(0, 10);
  const roster = useRosterDay(allowed ? today : '');
  // The TYPE is what the registry calls "الماركة", exactly as the vehicles table maps it. Gated
  // separately: the endpoint answers to `fleetVehicle.view`, which a drivers-only role may lack.
  const types = useVehicleTypes({ pageSize: 100 }, allowed && can('fleetVehicle.view'));

  if (!allowed) return null;
  return vehicleTodayFrom(roster.data, employeeId, (typeId) => {
    const type = types.data?.items.find((item) => item.id === typeId);
    return type === undefined ? null : localized(type.name, locale);
  });
};

/**
 * The preview. Its header is the DRIVER's identity — name, employee code and licence number —
 * because a scan of a driving licence is only meaningful next to the person it belongs to, and
 * those are the three facts that identify one driver among several with similar names. Under it,
 * on a day the driver is rostered, the vehicle they are on.
 */
export const DriverLicenseImagePreviewDialog = ({
  open,
  onClose,
  driver,
}: {
  open: boolean;
  onClose: () => void;
  driver: FleetDriverProfileDto | null;
}): JSX.Element => {
  const t = useT();
  // Deleting the scan is a full writer's only (owner, 2026-12-22): a branch user outside the
  // full-edit branch may upload or replace it, and never delete it.
  const fullEdit = useFleetFullEdit();
  const fileId = driver?.licenseImage?.fileId ?? null;
  const { url, loading, failed } = useDriverLicenseImageUrl(driver?.id ?? '', open ? fileId : null);
  const { name, code } = useEmployeeName(driver?.employeeId ?? '');
  const vehicleToday = useVehicleToday(driver?.employeeId ?? '', open);
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        // The widest the shell offers — this is a DOCUMENT being read, not a form being filled.
        size="xl"
        title={t('fleet.drivers.licenseImage.previewTitle')}
        description={
          driver === null
            ? ''
            : t('fleet.drivers.licenseImage.previewSubtitle', {
                driver: name ?? '—',
                code: code ?? '—',
                // A dash, not an empty string: the sentence names three facts and a blank one
                // would read as a missing WORD rather than as a number nobody has on file.
                license: driver.licenseNumber ?? '—',
              })
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
            {fullEdit('fleetDriver.manage') === true && (
              <Button variant="danger" onClick={() => setConfirming(true)}>
                {t('fleet.drivers.licenseImage.delete')}
              </Button>
            )}
          </>
        }
      >
        {vehicleToday !== null && (
          <p className="mb-3 text-sm font-medium text-slate-700 dark:text-slate-200">
            {t('fleet.drivers.licenseImage.vehicleToday', {
              code: vehicleToday.code,
              make: vehicleToday.make,
            })}
          </p>
        )}
        {loading && (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</p>
        )}
        {failed && (
          <p className="text-sm text-red-600 dark:text-red-400">
            {t('fleet.drivers.licenseImage.loadFailed')}
          </p>
        )}
        {url !== null && (
          <ZoomableImage
            src={url}
            alt={t('fleet.drivers.licenseImage.previewTitle')}
            latinFigures
          />
        )}
      </Dialog>

      <DriverLicenseImageDeleteDialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
          onClose();
        }}
        driver={driver}
      />
    </>
  );
};

/**
 * Print a driver's licence — the same document the vehicle registry prints, composed from what the
 * screen already knows about the profile. Offered from the row's actions.
 */
export const usePrintDriverLicence = (driver: FleetDriverProfileDto): (() => Promise<void>) => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { name, code } = useEmployeeName(driver.employeeId);
  return async (): Promise<void> => {
    // Who this licence belongs to, from the same cached record the row's own name column reads.
    const who =
      name === null ? (code ?? driver.employeeId) : `${name}${code === null ? '' : ` — ${code}`}`;
    try {
      await printLicenceRecord({
        title: t('fleet.drivers.licenseImage.printTitle'),
        subtitle: who,
        rows: [
          { label: t('fleet.drivers.columns.driver'), value: name ?? '—' },
          { label: t('fleet.drivers.columns.employeeCode'), value: code ?? '—' },
          // Latin in both languages, like every Fleet figure (owner, 2026-11-23); «—» when unset.
          {
            label: t('fleet.drivers.columns.licenseExpiresAt'),
            value: latinDate(driver.licenseExpiresAt, locale),
          },
        ],
        licenseImage: {
          heading: t('fleet.drivers.licenseImage.previewTitle'),
          caption: who,
          fetch: () => fetchDriverLicenseImage(driver.id),
        },
        locale,
      });
    } catch {
      // A blocked popup is the only way this throws; say so rather than failing silently.
      toast.error(t('fleet.drivers.licenseImage.popupBlocked'));
    }
  };
};

/**
 * The table's licence cell: «رفع رخصة السائق» — the dashed box with the cloud upload — when there
 * is no scan; when there is, the owner's image box with the eye, the replace arrow and the bin
 * (`row-actions-look`).
 */
export const DriverLicenseImageCell = ({
  driver,
  onPreview,
}: {
  driver: FleetDriverProfileDto;
  onPreview: (driver: FleetDriverProfileDto) => void;
}): JSX.Element => {
  const t = useT();
  const fullEdit = useFleetFullEdit();
  const upload = useUploadDriverLicenseImage();
  const [inputKey, setInputKey] = useState(0);
  const [confirming, setConfirming] = useState(false);
  // The server's answer, not the bare key: a branch user outside the full-edit branch is offered
  // `DriverLicenceImageNarrow` instead (owner, 2026-12-22).
  const mayManage = fullEdit('fleetDriver.manage') === true;

  const pick = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    await upload.mutateAsync({ id: driver.id, file });
    toast.success(t('fleet.drivers.licenseImage.uploaded'));
    // Remount the input so picking the SAME file again still fires a change event.
    setInputKey((k) => k + 1);
  };
  const fileInput = (labelKey: string): JSX.Element => (
    <input
      key={inputKey}
      type="file"
      accept={DRIVER_LICENSE_IMAGE_ACCEPT}
      className="hidden"
      disabled={upload.isPending}
      aria-label={t(labelKey)}
      title={t(labelKey)}
      onChange={(e) => void pick(e.target.files?.[0])}
    />
  );

  if (driver.licenseImage === null) {
    if (!mayManage) return <span className="text-slate-400">—</span>;
    // `relative` on the label is load-bearing: the hidden input must stay inside the cell, or a
    // table wide enough to scroll gains a horizontal scrollbar nothing on screen explains.
    return (
      <label
        data-driver-license-upload={driver.id}
        className={`${IMAGE_EMPTY_BOX} relative`}
        title={t('fleet.drivers.licenseImage.upload')}
      >
        <CloudUploadIcon className="h-4 w-4" />
        {fileInput('fleet.drivers.licenseImage.upload')}
      </label>
    );
  }

  return (
    <span data-driver-license-box={driver.id} className={IMAGE_GROUP}>
      {/* «عاوز لما ارفعها يبقى فيه حذف وتعديل و عين عشان المعاينه»: the eye, edit (replace) and
          delete. */}
      <button
        type="button"
        data-driver-license-view={driver.id}
        className={actionTone('view')}
        aria-label={t('fleet.drivers.licenseImage.view')}
        title={t('fleet.drivers.licenseImage.view')}
        onClick={() => onPreview(driver)}
      >
        <EyeIcon className="h-4 w-4" />
      </button>
      {mayManage && (
        <label
          data-driver-license-replace={driver.id}
          className={`${actionTone('upload')} relative cursor-pointer`}
          title={t('fleet.drivers.licenseImage.replace')}
        >
          <ArrowUpFromLineIcon className="h-4 w-4" />
          {fileInput('fleet.drivers.licenseImage.replace')}
        </label>
      )}
      {mayManage && (
        <button
          type="button"
          className={actionTone('delete')}
          aria-label={t('fleet.drivers.licenseImage.delete')}
          title={t('fleet.drivers.licenseImage.delete')}
          onClick={() => setConfirming(true)}
        >
          <Trash2Icon className="h-4 w-4" />
        </button>
      )}
      <DriverLicenseImageDeleteDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        driver={driver}
      />
    </span>
  );
};

/**
 * «استبدال صورة الرخصة؟» — the question a branch user is asked before his picture takes the place of
 * the one on file (owner, 2026-12-14). Nothing is sent until «استبدال»; «إلغاء» drops the file.
 * The old picture is not lost: the server keeps it as an earlier version of the file.
 */
export const DriverLicenceReplaceDialog = ({
  open,
  fileName,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  /** The file the reader picked — named, so he sees it is the one he meant. */
  fileName: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={t('fleet.drivers.licenseImage.replaceTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button data-driver-licence-replace-confirm="true" loading={busy} onClick={onConfirm}>
            {t('fleet.drivers.licenseImage.replaceConfirm')}
          </Button>
        </>
      }
    >
      <p
        data-driver-licence-replace-question="true"
        className="text-sm text-slate-600 dark:text-slate-300"
      >
        {t('fleet.drivers.licenseImage.replaceBody', { name: fileName })}
      </p>
    </Dialog>
  );
};

/**
 * The licence-picture cell of a branch user outside the full-edit branch (owner, 2026-12-22):
 * «يقدر يرفع صورة رخصه بس لسواق». Upload when there is no picture — on a driver with no file too,
 * which then gets a file carrying the picture alone — and, beside the eye, replace when there is
 * one, after «استبدال صورة الرخصة؟». There is NEVER a bin: a branch user does not delete it.
 *
 * Offered only on a driver of `reach` (the server's own reach for the key, so no button answers
 * 404). Anywhere else the reader sees what a reader sees: the eye on a picture, «—» without one.
 */
export const DriverLicenceImageNarrow = ({
  employeeId,
  driver,
  reach,
  onPreview,
}: {
  employeeId: string;
  /** His Fleet file, or `null` — a driver with no file yet. */
  driver: FleetDriverProfileDto | null;
  reach: ReaderBranches;
  onPreview: (driver: FleetDriverProfileDto) => void;
}): JSX.Element => {
  const t = useT();
  const person = useEmployeeRecord(employeeId);
  const upload = useUploadDriverLicenceImageByEmployee();
  const [inputKey, setInputKey] = useState(0);
  // The file picked to REPLACE the one on file, held until he answers the question.
  const [held, setHeld] = useState<File | null>(null);
  const offered = inReach(reach, person?.branchId);

  const send = async (file: File): Promise<void> => {
    try {
      // The file the screen read: a picture put there since answers 409, never a silent replace.
      await upload.mutateAsync({ employeeId, file, version: driver?.version ?? null });
      toast.success(t('fleet.drivers.licenseImage.uploaded'));
    } catch {
      // Said by the global toast: the mutation declares no `onError` of its own.
    } finally {
      setHeld(null);
      // Remount the input so picking the SAME file again still fires a change event.
      setInputKey((k) => k + 1);
    }
  };
  const pick = (file: File | undefined): void => {
    if (file === undefined) return;
    if (driver?.licenseImage == null) void send(file);
    else setHeld(file);
  };
  const fileInput = (labelKey: string): JSX.Element => (
    <input
      key={inputKey}
      type="file"
      accept={DRIVER_LICENSE_IMAGE_ACCEPT}
      className="hidden"
      disabled={upload.isPending}
      aria-label={t(labelKey)}
      title={t(labelKey)}
      onChange={(e) => pick(e.target.files?.[0])}
    />
  );

  if (!offered) {
    return driver === null ? (
      <span className="text-slate-400">—</span>
    ) : (
      <DriverLicenseImageCell driver={driver} onPreview={onPreview} />
    );
  }

  if (driver?.licenseImage == null) {
    return (
      <label
        data-driver-licence-narrow-upload={employeeId}
        className={`${IMAGE_EMPTY_BOX} relative`}
        title={t('fleet.drivers.licenseImage.upload')}
      >
        <CloudUploadIcon className="h-4 w-4" />
        {fileInput('fleet.drivers.licenseImage.upload')}
      </label>
    );
  }

  return (
    <span data-driver-licence-narrow-box={employeeId} className={IMAGE_GROUP}>
      <button
        type="button"
        data-driver-license-view={driver.id}
        className={actionTone('view')}
        aria-label={t('fleet.drivers.licenseImage.view')}
        title={t('fleet.drivers.licenseImage.view')}
        onClick={() => onPreview(driver)}
      >
        <EyeIcon className="h-4 w-4" />
      </button>
      <label
        data-driver-licence-narrow-replace={employeeId}
        className={`${actionTone('upload')} relative cursor-pointer`}
        title={t('fleet.drivers.licenseImage.replace')}
      >
        <ArrowUpFromLineIcon className="h-4 w-4" />
        {fileInput('fleet.drivers.licenseImage.replace')}
      </label>
      <DriverLicenceReplaceDialog
        open={held !== null}
        fileName={held?.name ?? ''}
        busy={upload.isPending}
        onConfirm={() => {
          if (held !== null) void send(held);
        }}
        onCancel={() => {
          setHeld(null);
          setInputKey((k) => k + 1);
        }}
      />
    </span>
  );
};

/**
 * The edit dialog's licence-image field: a thumbnail with view / delete / replace when a scan
 * exists, an upload button when it does not.
 *
 * It writes IMMEDIATELY rather than joining the form's save, and that is deliberate: the image is
 * a separate endpoint with its own version guard, so batching it into the profile PATCH would mean
 * one of the two writes silently winning. The user sees the result the moment it lands.
 */
export const DriverLicenseImageField = ({
  driver,
}: {
  driver: FleetDriverProfileDto;
}): JSX.Element => {
  const t = useT();
  const fullEdit = useFleetFullEdit();
  const upload = useUploadDriverLicenseImage();
  const [inputKey, setInputKey] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const mayManage = fullEdit('fleetDriver.manage') === true;
  const fileId = driver.licenseImage?.fileId ?? null;
  const { url, loading } = useDriverLicenseImageUrl(driver.id, fileId);

  const pick = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    await upload.mutateAsync({ id: driver.id, file });
    toast.success(t('fleet.drivers.licenseImage.uploaded'));
    setInputKey((k) => k + 1);
  };

  const picker = (labelKey: string): JSX.Element => (
    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
      <UploadIcon className="h-4 w-4" />
      {t(labelKey)}
      <input
        key={inputKey}
        type="file"
        accept={DRIVER_LICENSE_IMAGE_ACCEPT}
        className="hidden"
        disabled={upload.isPending}
        aria-label={t(labelKey)}
        title={t(labelKey)}
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </label>
  );

  if (driver.licenseImage === null) {
    return (
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-500 dark:text-slate-400">
          {t('fleet.drivers.licenseImage.none')}
        </span>
        {mayManage && picker('fleet.drivers.licenseImage.upload')}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {loading && (
        <span className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</span>
      )}
      {url !== null && (
        <button
          type="button"
          onClick={() => setPreviewing(true)}
          aria-label={t('fleet.drivers.licenseImage.view')}
          title={t('fleet.drivers.licenseImage.view')}
        >
          <img
            src={url}
            alt={t('fleet.drivers.licenseImage.previewTitle')}
            className="h-16 w-auto rounded-md border border-slate-200 object-contain dark:border-slate-800"
          />
        </button>
      )}
      <button
        type="button"
        className={actionTone('view')}
        aria-label={t('fleet.drivers.licenseImage.view')}
        title={t('fleet.drivers.licenseImage.view')}
        onClick={() => setPreviewing(true)}
      >
        <EyeIcon className="h-4 w-4" />
      </button>
      {mayManage && (
        <>
          {picker('fleet.drivers.licenseImage.replace')}
          <button
            type="button"
            className={actionTone('delete')}
            aria-label={t('fleet.drivers.licenseImage.delete')}
            title={t('fleet.drivers.licenseImage.delete')}
            onClick={() => setConfirming(true)}
          >
            <Trash2Icon className="h-4 w-4" />
          </button>
        </>
      )}
      <DriverLicenseImagePreviewDialog
        open={previewing}
        onClose={() => setPreviewing(false)}
        driver={driver}
      />
      <DriverLicenseImageDeleteDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        driver={driver}
      />
    </div>
  );
};

/**
 * A scan CHOSEN but not yet uploaded — because the profile it will hang on does not exist yet.
 *
 * «انا مش عاوز دى تظهر انا رفعت الصوره خلاص — عاوز بقى العين تظهر و علامه السله زى شاشه السيارات».
 * The field used to answer a chosen file with the upload button still sitting there and the file
 * NAME printed beside it, which reads as though nothing had happened: the one thing a reader
 * wants after picking an image is to see that it is the right one, and the name of a file off a
 * phone («333333333.png») tells them nothing.
 *
 * So it shows what the vehicles registry shows: the picture, an eye, and a bin. Same icons, same
 * button styling, same order — the difference is only in what they act on, because there is no id
 * to fetch from yet. The bytes are already in the browser, so the thumbnail and the preview both
 * come from an object URL over the `File` itself, and the bin simply unstages it rather than
 * calling a delete endpoint that has nothing to delete.
 */
const useLocalFileUrl = (file: File | null): string | null => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (file === null) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url;
};

export const StagedDriverLicenseImage = ({
  file,
  onClear,
}: {
  file: File;
  onClear: () => void;
}): JSX.Element => {
  const t = useT();
  const url = useLocalFileUrl(file);
  const [previewing, setPreviewing] = useState(false);

  return (
    <span className="flex flex-wrap items-center gap-2">
      {url !== null && (
        <button
          type="button"
          data-driver-license-staged-preview
          onClick={() => setPreviewing(true)}
          aria-label={t('fleet.drivers.licenseImage.view')}
          title={t('fleet.drivers.licenseImage.view')}
        >
          <img
            src={url}
            alt={t('fleet.drivers.licenseImage.previewTitle')}
            className="h-16 w-auto rounded-md border border-slate-200 object-contain dark:border-slate-800"
          />
        </button>
      )}
      <button
        type="button"
        className={actionTone('view')}
        aria-label={t('fleet.drivers.licenseImage.view')}
        title={t('fleet.drivers.licenseImage.view')}
        onClick={() => setPreviewing(true)}
      >
        <EyeIcon className="h-4 w-4" />
      </button>
      {/* The bin UNSTAGES. There is no profile and therefore no file on the server, so this asks
          no confirmation — nothing is lost that is not already sitting in the reader's own file
          picker, and a confirm dialog over a local choice would be ceremony. */}
      <button
        type="button"
        data-driver-license-unstage
        className={actionTone('delete')}
        aria-label={t('fleet.drivers.licenseImage.delete')}
        title={t('fleet.drivers.licenseImage.delete')}
        onClick={onClear}
      >
        <Trash2Icon className="h-4 w-4" />
      </button>

      <Dialog
        open={previewing}
        onClose={() => setPreviewing(false)}
        size="xl"
        title={t('fleet.drivers.licenseImage.previewTitle')}
        description={file.name}
        footer={
          <Button variant="secondary" onClick={() => setPreviewing(false)}>
            {t('common.close')}
          </Button>
        }
      >
        {url !== null && (
          <ZoomableImage
            src={url}
            alt={t('fleet.drivers.licenseImage.previewTitle')}
            latinFigures
          />
        )}
      </Dialog>
    </span>
  );
};

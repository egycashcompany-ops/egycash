// The vehicle license scan: the cell in the registry table, the preview dialog, and the hook that
// turns authorized bytes into something an `<img>` can show.
//
// Why bytes and not a URL: the file is guarded (ADR-023), so the platform's signed URL requires a
// bearer token — and an `<img src>` sends none. The image is fetched through the authenticated
// endpoint and handed to the browser as an object URL, which is also what makes the print view
// possible (the same blob becomes a data URL there).
import { useEffect, useState } from 'react';
import { type FleetVehicleDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useFleetFullEdit } from '../lib/use-fleet-full-edit';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { toast } from '../../../shared/ui/toast/toast-store';
import { EyeIcon, PrinterIcon, WandIcon } from '../../../shared/ui/icons';
import { ZoomableImage } from './ZoomableImage';
import { IMAGE_EMPTY_BOX, IMAGE_GROUP, actionTone } from './row-actions-look';
import { ArrowUpFromLineIcon, CloudUploadIcon, Trash2Icon } from './row-action-icons';
import { fetchVehicleLicenseImage } from '../api/fleet-api';
import {
  useDeleteVehicleLicenseImage,
  useFixVehicleLicenseImage,
  useUploadVehicleLicenseImage,
} from '../api/fleet-queries';

/** What the file picker offers and what the server's category accepts — kept in step deliberately. */
export const LICENSE_IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

/**
 * Load the vehicle's license bytes as an object URL, revoking the previous one on every change.
 *
 * Keyed on `fileId` rather than the vehicle: replacing the image mints a new file, and that is
 * exactly when the browser must be told to stop showing the old one.
 */
export const useLicenseImageUrl = (
  vehicleId: string,
  fileId: string | null,
): { url: string | null; loading: boolean; failed: boolean } => {
  const [state, setState] = useState<{ url: string | null; loading: boolean; failed: boolean }>({
    url: null,
    loading: false,
    failed: false,
  });

  useEffect(() => {
    if (fileId === null || vehicleId === '') {
      setState({ url: null, loading: false, failed: false });
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    setState({ url: null, loading: true, failed: false });
    void fetchVehicleLicenseImage(vehicleId)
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
  }, [vehicleId, fileId]);

  return state;
};

/**
 * The delete confirmation, shared by the preview and the table cell so both routes to "remove this
 * scan" ask the same question and say the same thing about what is (and is not) removed.
 */
export const LicenseImageDeleteDialog = ({
  open,
  onClose,
  vehicle,
}: {
  open: boolean;
  onClose: () => void;
  vehicle: FleetVehicleDto | null;
}): JSX.Element => {
  const t = useT();
  const remove = useDeleteVehicleLicenseImage();

  const confirm = async (): Promise<void> => {
    if (vehicle === null) return;
    await remove.mutateAsync(vehicle.id);
    toast.success(t('fleet.vehicles.licenseImage.deleted'));
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('fleet.vehicles.licenseImage.deleteTitle')}
      description={vehicle === null ? '' : `${vehicle.code} — ${vehicle.plateNumber}`}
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
        {t('fleet.vehicles.licenseImage.deleteBody')}
      </p>
    </Dialog>
  );
};

/**
 * The preview (§8). Its header is the vehicle's identity because a scan of a license is only
 * meaningful next to the car it belongs to — code and make, from the real record.
 */
export const LicenseImagePreviewDialog = ({
  open,
  onClose,
  vehicle,
  typeName,
}: {
  open: boolean;
  onClose: () => void;
  vehicle: FleetVehicleDto | null;
  /** The vehicle TYPE's localized name — what the registry means by "make". */
  typeName: string;
}): JSX.Element => {
  const t = useT();
  // A full writer's only (owner, 2026-12-22): a branch user outside the full-edit branch reads the
  // scan and changes nothing — no wand, no delete.
  const fullEdit = useFleetFullEdit();
  // The page hands this dialog the vehicle it was opened with, and does not hand it a new one when
  // the wand files the cut. So the cut's file is remembered here, and the picture is fetched by it
  // at once: the licence changes in front of the reader, without closing and opening again.
  const [fixedFile, setFixedFile] = useState<{ vehicleId: string; fileId: string } | null>(null);
  const fileId =
    fixedFile !== null && fixedFile.vehicleId === vehicle?.id
      ? fixedFile.fileId
      : (vehicle?.licenseImage?.fileId ?? null);
  const { url, loading, failed } = useLicenseImageUrl(vehicle?.id ?? '', open ? fileId : null);
  const [confirming, setConfirming] = useState(false);
  const fix = useFixVehicleLicenseImage();
  // The wand, like the national ID card's: the reader finds the licence by its QR code, cuts it
  // out and stands it upright; the photo before stays as the file's earlier version.
  const mayFix =
    fullEdit('fleetVehicle.edit') === true && vehicle !== null && vehicle.status !== 'disposed';

  const straighten = async (): Promise<void> => {
    if (vehicle === null) return;
    const result = await fix.mutateAsync(vehicle.id);
    if (result.outcome === 'fixed') {
      const cutFileId = result.vehicle.licenseImage?.fileId;
      if (cutFileId !== undefined) setFixedFile({ vehicleId: vehicle.id, fileId: cutFileId });
      toast.success(
        t(
          result.notWhole
            ? 'fleet.vehicles.licenseImage.fixedNotWhole'
            : 'fleet.vehicles.licenseImage.fixed',
        ),
      );
    } else if (result.outcome === 'notFound') {
      toast.error(t('fleet.vehicles.licenseImage.fixNotFound'));
    } else {
      toast.error(t('fleet.vehicles.licenseImage.fixUnavailable'));
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        // The widest the shell offers, because this is a DOCUMENT being read, not a form being
        // filled: at `md` the scan sat in a 32rem box with a plate number three pixels tall.
        size="xl"
        title={t('fleet.vehicles.licenseImage.previewTitle')}
        description={
          vehicle === null
            ? ''
            : t('fleet.vehicles.licenseImage.previewSubtitle', {
                code: vehicle.code,
                make: typeName,
              })
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
            {mayFix && url !== null && (
              <Button
                variant="secondary"
                data-vehicle-license-fix={vehicle.id}
                loading={fix.isPending}
                leftIcon={<WandIcon className="h-4 w-4" />}
                onClick={() => void straighten()}
                title={t('fleet.vehicles.licenseImage.fix')}
              >
                {t('fleet.vehicles.licenseImage.fix')}
              </Button>
            )}
            {fullEdit('fleetVehicle.edit') === true && vehicle?.status !== 'disposed' && (
              <Button variant="danger" onClick={() => setConfirming(true)}>
                {t('fleet.vehicles.licenseImage.delete')}
              </Button>
            )}
          </>
        }
      >
        {loading && (
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('common.loading')}</p>
        )}
        {failed && (
          <p className="text-sm text-red-600 dark:text-red-400">
            {t('fleet.vehicles.licenseImage.loadFailed')}
          </p>
        )}
        {url !== null && (
          <ZoomableImage
            src={url}
            alt={t('fleet.vehicles.licenseImage.previewTitle')}
            latinFigures
          />
        )}
      </Dialog>

      <LicenseImageDeleteDialog
        open={confirming}
        onClose={() => {
          setConfirming(false);
          onClose();
        }}
        vehicle={vehicle}
      />
    </>
  );
};

/**
 * The registry table's license-image cell (§8): the dashed box with the cloud upload when there is
 * no scan; when there is, the owner's image box — the eye, the replace arrow, the printer and the
 * bin (`row-actions-look`). Upload and replace post straight from the cell and the row repaints
 * from the invalidated subtree — no page reload, and no dialog for a one-step action.
 */
export const VehicleLicenseImageCell = ({
  vehicle,
  onPreview,
  onPrint,
}: {
  vehicle: FleetVehicleDto;
  onPreview: (vehicle: FleetVehicleDto) => void;
  /**
   * PRINT THIS CAR'S LICENCE RECORD — «عاوز اضيف زرار الطباعه هنا للعربيه فى خانة صوره الرخصه».
   *
   * The registry already prints, from the actions column at the far end of a fourteen-column row.
   * The reader who wants a licence printed is looking at the licence: they have just opened the
   * scan, or they are scanning down this column for the cars that have one. Asking them to travel
   * to the other end of the row for the same action is what the request is about.
   *
   * The page keeps the printing — it holds the catalog names the sheet is made of — so this is a
   * callback rather than a second copy of `printLicenceRecord`, and the button and the one in the
   * actions column produce exactly the same sheet. Optional, so the other callers of this cell
   * (the vehicle's own page) are unchanged and do not grow a control they did not ask for.
   */
  onPrint?: (vehicle: FleetVehicleDto) => void;
}): JSX.Element => {
  const t = useT();
  const fullEdit = useFleetFullEdit();
  const upload = useUploadVehicleLicenseImage();
  const [inputKey, setInputKey] = useState(0);
  const [confirming, setConfirming] = useState(false);
  // UPLOAD AND DELETE ARE NOT THE SAME PERMISSION QUESTION, and folding them into one flag hid a
  // control the server was happy to serve. `setLicenseImage` refuses a disposed vehicle
  // (`vehicle.service.ts`, §4.1 — its record does not change while it is out of the fleet), but
  // `deleteLicenseImage` has no such check and answers 200: removing a scan is data hygiene, not
  // an edit to the record. The old single `mayEdit` gated both on the status, so a «مكهنة» car's
  // scan could not be deleted from the screen even though `DELETE …/license-image` would have
  // done it — and the comment that used to sit here asserted the opposite, which is how it
  // survived. Bringing the car back to active is now also an option; this is the other half.
  //
  // Both ask the SERVER's answer, not the bare key (owner, 2026-12-22): «ميعرفش يعدل على اى حاجه فى
  // شاشة السيارات» — a branch user outside the full-edit branch gets the eye and the printer only.
  const fullWriter = fullEdit('fleetVehicle.edit') === true;
  const mayUpload = fullWriter && vehicle.status !== 'disposed';
  const mayDelete = fullWriter;

  const pick = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return;
    await upload.mutateAsync({ id: vehicle.id, file });
    toast.success(t('fleet.vehicles.licenseImage.uploaded'));
    // Remount the input so picking the SAME file again still fires a change event.
    setInputKey((k) => k + 1);
  };
  // The hidden picker behind the upload and the replace — `relative` on their labels keeps it
  // inside the cell, so a wide table gains no scrollbar nothing on screen explains.
  const fileInput = (labelKey: string): JSX.Element => (
    <input
      key={inputKey}
      type="file"
      accept={LICENSE_IMAGE_ACCEPT}
      className="hidden"
      disabled={upload.isPending}
      aria-label={t(labelKey)}
      title={t(labelKey)}
      onChange={(e) => void pick(e.target.files?.[0])}
    />
  );

  if (vehicle.licenseImage === null) {
    // Nothing to delete and nothing allowed to be added — a disposed car with no scan shows a dash.
    if (!mayUpload) return <span className="text-slate-400">—</span>;
    return (
      <label
        className={`${IMAGE_EMPTY_BOX} relative`}
        data-vehicle-license-upload={vehicle.id}
        title={t('fleet.vehicles.licenseImage.upload')}
      >
        <CloudUploadIcon className="h-4 w-4" />
        <span className="sr-only">{t('fleet.vehicles.licenseImage.upload')}</span>
        {fileInput('fleet.vehicles.licenseImage.upload')}
      </label>
    );
  }

  return (
    <span className={IMAGE_GROUP} data-image-actions="vehicle-license">
      <button
        type="button"
        className={actionTone('view')}
        aria-label={t('fleet.vehicles.licenseImage.view')}
        title={t('fleet.vehicles.licenseImage.view')}
        onClick={() => onPreview(vehicle)}
      >
        <EyeIcon className="h-4 w-4" />
      </button>
      {/* A new scan in place of this one — the server keeps the old file as history. */}
      {mayUpload && (
        <label
          data-vehicle-license-replace={vehicle.id}
          className={`${actionTone('upload')} relative cursor-pointer`}
          title={t('fleet.vehicles.licenseImage.replace')}
        >
          <ArrowUpFromLineIcon className="h-4 w-4" />
          <span className="sr-only">{t('fleet.vehicles.licenseImage.replace')}</span>
          {fileInput('fleet.vehicles.licenseImage.replace')}
        </label>
      )}
      {onPrint !== undefined && (
        <button
          type="button"
          data-vehicle-license-print={vehicle.id}
          className={actionTone('print')}
          aria-label={t('fleet.vehicles.print.action')}
          title={t('fleet.vehicles.print.action')}
          onClick={() => onPrint(vehicle)}
        >
          <PrinterIcon className="h-4 w-4" />
        </button>
      )}
      {mayDelete && (
        <button
          type="button"
          data-vehicle-license-delete={vehicle.id}
          className={actionTone('delete')}
          aria-label={t('fleet.vehicles.licenseImage.delete')}
          title={t('fleet.vehicles.licenseImage.delete')}
          onClick={() => setConfirming(true)}
        >
          <Trash2Icon className="h-4 w-4" />
        </button>
      )}
      <LicenseImageDeleteDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        vehicle={vehicle}
      />
    </span>
  );
};

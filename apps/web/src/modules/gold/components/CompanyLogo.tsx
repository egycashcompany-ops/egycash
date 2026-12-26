// An owner's logo: the one uploaded for it, else the bank's own mark when the owner is a bank
// (`bank-logos.ts`), else its initial.
//
// A stored file is not addressable by URL — it needs a download ticket — so this goes through the
// platform's `useFileTicket` rather than pointing an <img> at an API path that would 401.
import { useFileTicket } from '../../../shared/lib/file-ticket';
import { bankLogoUrl } from '../lib/bank-logos';

type LogoProps = { fileId: string | null; name: string; size?: number };

const boxStyle = (size: number) => ({
  width: size,
  height: size,
  borderRadius: Math.max(4, Math.round(size / 4)),
  fontSize: Math.max(10, Math.round(size * 0.46)),
});

const Picture = ({ src, size }: { src: string; size: number }): JSX.Element => (
  <img
    src={src}
    alt=""
    style={boxStyle(size)}
    className="shrink-0 border border-slate-200 bg-white object-contain p-px dark:border-slate-700"
  />
);

// The owner's initial — what shows while the logo loads, and for an owner with no logo at all.
const Initial = ({ name, size }: { name: string; size: number }): JSX.Element => (
  <span
    style={boxStyle(size)}
    className="grid shrink-0 place-items-center bg-brand-50 font-bold leading-none text-brand-700 dark:bg-brand-950/50 dark:text-brand-300"
  >
    {name.slice(0, 1)}
  </span>
);

// Only an owner that HAS a logo asks for a download ticket, so a list of owners without logos
// costs no requests.
const StoredLogo = ({
  fileId,
  name,
  size,
}: {
  fileId: string;
  name: string;
  size: number;
}): JSX.Element => {
  const ticket = useFileTicket(fileId);
  const url = ticket.data?.url;
  return url === undefined ? (
    <Initial name={name} size={size} />
  ) : (
    <Picture src={url} size={size} />
  );
};

export const CompanyLogo = ({ fileId, name, size = 40 }: LogoProps): JSX.Element => {
  if (fileId !== null) return <StoredLogo fileId={fileId} name={name} size={size} />;
  const bank = bankLogoUrl(name);
  return bank === null ? <Initial name={name} size={size} /> : <Picture src={bank} size={size} />;
};

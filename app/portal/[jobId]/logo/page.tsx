import Link from "next/link";
import { notFound } from "next/navigation";
import { portalJob } from "@/lib/portal/job";
import { Card, PageHeader, Pill } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { logoUrl } from "@/lib/logos/files";
import { LOGO_TYPES, logoSettledFor, logoShowsInline } from "@/lib/logos/types";
import { ConfirmLogoButton, LogoUploader } from "./uploader";

// The league's logo. One is kept per league and used until the league sends
// a new one, so a league with a logo on file is shown it and asked whether it
// is still the one to use.
export default async function LogoPage({ params }: PageProps<"/portal/[jobId]/logo">) {
  const { jobId } = await params;
  const ctx = await portalJob(jobId);
  if (!ctx) notFound();

  const { data: job } = await ctx.supabase.from("jobs").select("org_id, created_at").eq("id", jobId).maybeSingle();
  const { data: logo } = job?.org_id
    ? await ctx.supabase.from("organization_logos").select("storage_path, file_name, mime_type, uploaded_at, confirmed_at").eq("org_id", job.org_id).maybeSingle()
    : { data: null };
  const url = logo ? await logoUrl(logo.storage_path, logo.file_name) : null;
  const settled = !!job && logoSettledFor(job.created_at, logo);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href={`/portal/${jobId}`} className="text-muted hover:text-text">
          ← {ctx.job.name}
        </Link>
      </p>
      <PageHeader eyebrow="Photo day" title="League logo">
        {settled && <Pill tone="ok">Done</Pill>}
      </PageHeader>

      {!job?.org_id ? (
        <Card>
          <p className="text-sm text-muted">This photo day is not linked to a league yet, so there is no logo to keep. We will sort that out on our side.</p>
        </Card>
      ) : logo ? (
        <Card title={settled ? "The logo we will use" : "Is this still your logo?"}>
          {url && logoShowsInline(logo.mime_type) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={`${ctx.job.name} logo on file`} className="max-h-56 max-w-full rounded-lg border border-line bg-white object-contain p-4" />
          ) : (
            <p className="text-sm">
              {logo.file_name} ({LOGO_TYPES[logo.mime_type] ?? "file"}){" "}
              {url && (
                <a href={url} className="text-accent hover:underline">
                  Download to check it
                </a>
              )}
            </p>
          )}
          <p className="mt-3 text-sm text-muted">
            On file since {formatDate(logo.uploaded_at.slice(0, 10))}.{" "}
            {settled
              ? "We use it on your team and league photo products until you send a new one."
              : "We use it on your team and league photo products. Tell us it is still right, or send the new one."}
          </p>
          {ctx.canEdit ? (
            <div className="mt-4 flex flex-wrap items-start gap-4">
              {!settled && <ConfirmLogoButton jobId={jobId} />}
              <LogoUploader jobId={jobId} label="Upload a new logo" />
            </div>
          ) : (
            <p className="mt-4 text-sm text-muted">{ctx.viewer.staff ? "Only the office can change the logo here." : "This opens once your date is confirmed."}</p>
          )}
        </Card>
      ) : (
        <Card title="Send us your logo">
          <p className="mb-4 text-sm text-muted">
            We do not have a logo on file for your league. We use it on team and league photo products, and keep it for future seasons so you only send it once.
          </p>
          {ctx.canEdit ? (
            <LogoUploader jobId={jobId} label="Choose a logo file" />
          ) : (
            <p className="text-sm text-muted">{ctx.viewer.staff ? "Only the office can add the logo here." : "This opens once your date is confirmed."}</p>
          )}
        </Card>
      )}
    </>
  );
}

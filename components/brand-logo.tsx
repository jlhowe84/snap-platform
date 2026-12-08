/* eslint-disable @next/next/no-img-element */

/**
 * The company wordmark: red on light pages, light on dark pages (the page's
 * theme picks one, see .logo-on-light in globals.css). Falls back to the
 * company's name as text when there is no name to stand in for.
 *
 * Preview note: the two files in /public/brand are SNAP's. Before this goes
 * live for a second company the logo moves to Settings beside the company
 * name, like the rest of the company's details.
 */
export function BrandLogo({ companyName, className = "h-7" }: { companyName: string | null; className?: string }) {
  const alt = companyName ?? "Photo Day";
  return (
    <>
      <img src="/brand/snap-logo-red.png" alt={alt} width={600} height={164} className={`logo-on-light w-auto ${className}`} />
      <img src="/brand/snap-logo-light.png" alt={alt} width={600} height={164} className={`logo-on-dark w-auto ${className}`} />
    </>
  );
}

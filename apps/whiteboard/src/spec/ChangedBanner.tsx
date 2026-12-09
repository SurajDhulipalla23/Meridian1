/** Reassures the owner that editing after a submit never alters what was already submitted. */
export function ChangedBanner({ latestVersion }: { latestVersion: number }) {
  return (
    <p className="banner" role="status">
      The whiteboard has changed since v{latestVersion} was submitted. v{latestVersion} is unchanged — submit again to create v{latestVersion + 1}.
    </p>
  );
}

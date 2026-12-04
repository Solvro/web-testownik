import { ModeToggle } from "@/components/mode-toggle";
import { PwaInstallGuide } from "@/components/pwa-install-guide";

import { CopyJWTAccessTokenButton } from "./copy-jwt-button";

export function NavbarActions() {
  return (
    <>
      <CopyJWTAccessTokenButton />
      <PwaInstallGuide />
      <ModeToggle />
    </>
  );
}

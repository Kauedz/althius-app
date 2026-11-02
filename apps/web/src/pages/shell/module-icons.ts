import type { LucideIcon } from "lucide-react";
import { Building2, Radar, Send, ShieldCheck } from "lucide-react";
import type { ShellModuleId } from "../../lib/shell-modules";

/** The icon each work module has in the sidebar and above its page. */
export const MODULE_ICONS: Record<ShellModuleId, LucideIcon> = {
  accounts: Building2,
  sequences: Send,
  signals: Radar,
  approvals: ShieldCheck,
};

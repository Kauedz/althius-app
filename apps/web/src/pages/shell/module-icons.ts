import type { Icon } from "@phosphor-icons/react";
import {
  BookOpen,
  Buildings,
  Lightning,
  Megaphone,
  PaperPlaneTilt,
  Question,
  SealCheck,
  SquaresFour,
} from "@phosphor-icons/react";
import type { ShellPageModuleId } from "../../lib/shell-modules";

/** The icon each work module has in the sidebar and above its page. */
export const MODULE_ICONS: Record<ShellPageModuleId, Icon> = {
  accounts: Buildings,
  memory: BookOpen,
  hub: SquaresFour,
  sequences: PaperPlaneTilt,
  signals: Lightning,
  marketing: Megaphone,
  approvals: SealCheck,
  help: Question,
};

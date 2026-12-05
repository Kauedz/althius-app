import { useLingui } from "@lingui/react/macro";
import type { Icon } from "@phosphor-icons/react";
import {
  Bell,
  Brain,
  ChatCircle,
  CloudArrowDown,
  Cpu,
  CreditCard,
  Gauge,
  Gear,
  Key,
  Keyboard,
  Monitor,
  Plug,
  ShieldCheck,
  SpeakerHigh,
  UserCircle,
  Wallet,
} from "@phosphor-icons/react";
import type { SettingsSection } from "./shell-overlay";

export type SettingsNavItem = {
  id: SettingsSection;
  label: string;
  icon: Icon;
};

/** The settings sections this deployment offers, in nav order; Space opens from its own menu. */
export function useSettingsNavItems(available: {
  wallet: boolean;
  computer: boolean;
  billing: boolean;
  updates: boolean;
}): SettingsNavItem[] {
  const { t } = useLingui();
  return [
    { id: "profile", label: t`Profile`, icon: UserCircle },
    { id: "general", label: t`General`, icon: Gear },
    { id: "notifications", label: t`Notifications`, icon: Bell },
    { id: "models", label: t`Models`, icon: Cpu },
    { id: "voice", label: t`Voice`, icon: SpeakerHigh },
    { id: "keyboard", label: t`Keyboard`, icon: Keyboard },
    { id: "confirmations", label: t`Approvals`, icon: ShieldCheck },
    { id: "vault", label: t`Vault`, icon: Key },
    { id: "messaging" as const, label: t`Messengers`, icon: ChatCircle },
    { id: "connectors" as const, label: t`Connectors`, icon: Plug },
    ...(available.wallet ? [{ id: "wallet" as const, label: t`Wallet`, icon: Wallet }] : []),
    { id: "memory", label: t`Memory`, icon: Brain },
    { id: "usage", label: t`Usage`, icon: Gauge },
    ...(available.computer ? [{ id: "computer" as const, label: t`Computer`, icon: Monitor }] : []),
    ...(available.billing ? [{ id: "billing" as const, label: t`Billing`, icon: CreditCard }] : []),
    ...(available.updates
      ? [{ id: "updates" as const, label: t`Updates`, icon: CloudArrowDown }]
      : []),
  ];
}

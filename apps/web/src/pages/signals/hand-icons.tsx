import type { ComponentType, SVGProps } from "react";

/**
 * The hand-drawn icons of the brand manual (v2.0, cap. 08): 24×24 grid, 1.8px stroke, round
 * terminals and joins, no fill, no duo-tone — copied from the Orbe & Sinais mock, not from a
 * geometric icon set. The stroke is currentColor, so the icon takes the ink of its card.
 */
function HandIcon({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

/** A briefcase: jobs, hiring, registries and contracts. */
export function BriefcaseHandIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <HandIcon {...props}>
      <path d="M4.6 8.3 L19.4 7.9 L19.7 18.9 L4.3 19.2 Z" />
      <path d="M9.1 8.1 L9.3 5.9 Q12.1 4.8 14.9 5.7 L15.1 8" />
      <path d="M4.4 13.6 L19.6 13.3" />
    </HandIcon>
  );
}

/** A person: people, teams, decision-makers. */
export function PersonHandIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <HandIcon {...props}>
      <path d="M12.1 4.3 C14.6 4.1 16.1 6 15.9 8.4 C15.7 10.7 13.9 12.3 11.9 12.1 C9.9 11.9 8.4 10.3 8.6 8.1 C8.8 5.9 10.1 4.4 12.1 4.3 Z" />
      <path d="M5.1 19.6 C5.3 15.9 8.4 14.1 12.1 14.2 C15.8 14.3 18.9 16.1 19.1 19.7" />
    </HandIcon>
  );
}

/** A newspaper: news and public presence. */
export function NewsHandIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <HandIcon {...props}>
      <path d="M4.2 5.6 L15.6 5.3 L15.9 18.6 L4.4 18.9 Z" />
      <path d="M7.1 9.1 L12.6 8.9" />
      <path d="M7.1 12.1 L12.6 11.9" />
      <path d="M7.1 15.1 L10.6 14.9" />
      <path d="M15.6 8.1 L19.6 7.9 L19.9 15.6" />
    </HandIcon>
  );
}

/** A radar: reputation, market, and anything the bots are scanning for. */
export function RadarHandIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <HandIcon {...props}>
      <circle cx="12" cy="13.5" r="1.7" fill="currentColor" stroke="none" />
      <path d="M7.6 10 Q12 5.6 16.4 10.2" />
      <path d="M5.1 7.2 Q12 1.6 18.9 7.6" />
    </HandIcon>
  );
}

/** An arrow: the way forward, used in card footers. */
export function ArrowHandIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <HandIcon {...props}>
      <path d="M4.2 12.1 L18.6 11.9" />
      <path d="M14.6 6.6 L19.2 12 L14.8 17.6" />
    </HandIcon>
  );
}

const FAMILY_ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  "pessoas-e-equipes": PersonHandIcon,
  "noticias-e-presenca": NewsHandIcon,
  "reputacao-e-mercado": RadarHandIcon,
  "registros-e-contratos": BriefcaseHandIcon,
  "relacionamento-e-testes": RadarHandIcon,
};

/** The hand-drawn icon of a signal family; radar when the family has none of its own. */
export const familyIcon = (familyId: string): ComponentType<SVGProps<SVGSVGElement>> =>
  FAMILY_ICONS[familyId] ?? RadarHandIcon;

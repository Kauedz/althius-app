import { cn } from "@althius/ui-web/lib/utils";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import type { VariantProps } from "class-variance-authority";
import { cva } from "class-variance-authority";

const STATUS_CHIP_BASE =
  "h-[22px] rounded-full border-transparent px-2 py-0 text-[12px] font-normal";

const badgeVariants = cva(
  "group/badge inline-flex h-[22px] w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0 text-[12px] font-normal whitespace-nowrap transition-colors focus-brand aria-invalid:border-destructive [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        secondary: "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive: `${STATUS_CHIP_BASE} bg-destructive/12 text-destructive`,
        success: `${STATUS_CHIP_BASE} bg-success/12 text-success`,
        warning: `${STATUS_CHIP_BASE} bg-warning/12 text-warning`,
        neutral: `${STATUS_CHIP_BASE} bg-foreground/[0.06] text-muted-foreground`,
        signal: `${STATUS_CHIP_BASE} bg-primary/12 text-primary`,
        outline:
          "border-border/60 text-foreground [a]:hover:bg-foreground/[0.06] [a]:hover:text-foreground",
        ghost: "hover:bg-foreground/[0.06] hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      } as const satisfies Record<string, string>,
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  });
}

export { Badge, badgeVariants };

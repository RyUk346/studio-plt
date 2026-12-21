export const inputClass =
  "h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink outline-none placeholder:text-muted focus-visible:border-accent-strong focus-visible:ring-1 focus-visible:ring-accent-strong";

const BUTTON_STYLES = {
  primary: "bg-accent text-white hover:bg-accent-hover",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-raised",
  ghost: "text-muted hover:bg-raised hover:text-ink",
  danger: "text-danger hover:bg-danger-soft",
};

export const buttonClass = (variant = "secondary", size = "md") =>
  `inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong disabled:cursor-not-allowed disabled:opacity-50 ${
    size === "sm" ? "h-8 gap-1.5 px-3 text-[13px]" : "h-10 gap-2 px-4 text-sm"
  } ${BUTTON_STYLES[variant]}`;

import React, { forwardRef } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import clsx from "clsx";
import { twMerge } from "tailwind-merge";
import { MessageCircle, LoaderCircle, AlertCircle } from "lucide-react";
export const cn = (...input: Parameters<typeof clsx>) => twMerge(clsx(input));
const buttonVariants = cva("kb-btn", {
  variants: {
    variant: {
      default: "primary",
      outline: "outline",
      ghost: "ghost",
      danger: "danger",
    },
    size: { default: "", sm: "small", icon: "icon-button" },
  },
  defaultVariants: { variant: "default", size: "default" },
});
export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
export const Input = forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input className={cn("kb-input", className)} ref={ref} {...props} />
));
Input.displayName = "Input";
export const Textarea = forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea className={cn("kb-input", className)} ref={ref} {...props} />
));
Textarea.displayName = "Textarea";
export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand">
      <span className="brand-icon">
        <MessageCircle size={21} strokeWidth={2.7} />
      </span>
      {!compact && (
        <span>
          kb<span className="brand-accent">.</span>chat
        </span>
      )}
    </div>
  );
}
export function Avatar({ name, size = 38 }: { name?: string; size?: number }) {
  const initials = (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((x) => x[0]?.toUpperCase())
    .join("");
  const hue = [...(name || "")].reduce((s, x) => s + x.charCodeAt(0), 0) % 360;
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        background: `hsl(${hue} 44% 91%)`,
        color: `hsl(${hue} 46% 34%)`,
      }}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
export function Loading() {
  return (
    <div className="center-state">
      <LoaderCircle className="spin" size={25} />
      <span>Cargando…</span>
    </div>
  );
}
export function ErrorState({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <div className="error-state" role="alert">
      <AlertCircle size={18} />
      <span>
        {error instanceof Error
          ? error.message
          : "No se pudo completar la solicitud"}
      </span>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry}>
          Reintentar
        </Button>
      )}
    </div>
  );
}
export function Empty({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="center-state">
      <span className="empty-icon">
        <MessageCircle size={25} />
      </span>
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Status({ status }: { status: string }) {
  return (
    <span className={"status " + status}>
      <i />
      {(
        { open: "Abierta", pending: "Pendiente", closed: "Cerrada" } as Record<
          string,
          string
        >
      )[status] || status}
    </span>
  );
}
export const dateLabel = (date?: string) =>
  date
    ? new Intl.DateTimeFormat("es-AR", {
        hour: "2-digit",
        minute: "2-digit",
        day: "numeric",
        month: "short",
      }).format(new Date(date))
    : "";

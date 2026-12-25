/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Copied from https://shadcn-solid.netlify.app/docs/components/alert-dialog

import type { ComponentProps, ValidComponent } from "solid-js"
import { splitProps } from "solid-js"
import { AlertDialog as AlertDialogPrimitive } from "@kobalte/core/alert-dialog"

import { cx } from "@/lib/cva"

import { buttonVariants } from "./button"
import { CapLabel } from "./cap-label"

export const AlertDialogPortal = AlertDialogPrimitive.Portal

export type AlertDialogProps = ComponentProps<typeof AlertDialogPrimitive>

export const AlertDialog = (props: AlertDialogProps) => {
  return <AlertDialogPrimitive data-slot="alert-dialog" {...props} />
}

export type AlertDialogTriggerProps<T extends ValidComponent = "button"> =
  ComponentProps<typeof AlertDialogPrimitive.Trigger<T>>

export const AlertDialogTrigger = <T extends ValidComponent = "button">(
  props: AlertDialogTriggerProps<T>,
) => {
  return (
    <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />
  )
}

export type AlertDialogOverlayProps<T extends ValidComponent = "div"> =
  ComponentProps<typeof AlertDialogPrimitive.Overlay<T>>

export const AlertDialogOverlay = <T extends ValidComponent = "div">(
  props: AlertDialogOverlayProps<T>,
) => {
  const [, rest] = splitProps(props as AlertDialogOverlayProps, ["class"])

  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
      class={cx(
        "data-[expanded]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[expanded]:fade-in-0 fixed inset-0 z-50 bg-overlay",
        props.class,
      )}
      {...rest}
    />
  )
}

export type AlertDialogContentProps<T extends ValidComponent = "div"> =
  ComponentProps<typeof AlertDialogPrimitive.Content<T>>

export const AlertDialogContent = <T extends ValidComponent = "div">(
  props: AlertDialogContentProps<T>,
) => {
  const [local, rest] = splitProps(props as AlertDialogContentProps, ["class", "onOpenAutoFocus", "onCloseAutoFocus"])

  // Opened from a plain button rather than a Trigger, Kobalte doesn't know
  // where focus came from, so it's handed back here when the dialog closes.
  let opener: HTMLElement | null = null

  // Keep the portal: rendered inline, the dialog sits inside the page Kobalte
  // hides from screen readers while open, so neither they nor focus reach it.
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        class={cx(
          "bg-popover data-[expanded]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[expanded]:fade-in-0 data-[closed]:zoom-out-95 data-[expanded]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-5 rounded-xl border border-border-strong p-5 shadow-lg duration-200 sm:max-w-[400px]",
          local.class,
        )}
        onOpenAutoFocus={(event: Event) => {
          opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
          local.onOpenAutoFocus?.(event)
        }}
        onCloseAutoFocus={(event: Event) => {
          local.onCloseAutoFocus?.(event)
          if (event.defaultPrevented || !opener?.isConnected) return
          event.preventDefault()
          opener.focus()
        }}
        {...rest}
      />
    </AlertDialogPortal>
  )
}

export type AlertDialogHeaderProps = ComponentProps<"div">

export const AlertDialogHeader = (props: AlertDialogHeaderProps) => {
  const [, rest] = splitProps(props, ["class"])

  return (
    <div
      data-slot="alert-dialog-header"
      class={cx("flex flex-col gap-1.5 text-center sm:text-left", props.class)}
      {...rest}
    />
  )
}

export type AlertDialogFooterProps = ComponentProps<"div">

export const AlertDialogFooter = (props: AlertDialogFooterProps) => {
  const [, rest] = splitProps(props, ["class"])

  return (
    <div
      data-slot="alert-dialog-footer"
      class={cx(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        props.class,
      )}
      {...rest}
    />
  )
}

export type AlertDialogTitleProps<T extends ValidComponent = "h2"> =
  ComponentProps<typeof AlertDialogPrimitive.Title<T>>

export const AlertDialogTitle = <T extends ValidComponent = "h2">(
  props: AlertDialogTitleProps<T>,
) => {
  const [, rest] = splitProps(props as AlertDialogTitleProps, ["class"])

  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      class={cx("text-[15px] leading-5 font-medium text-foreground", props.class)}
      {...rest}
    />
  )
}

export type AlertDialogDescriptionProps<T extends ValidComponent = "p"> =
  ComponentProps<typeof AlertDialogPrimitive.Description<T>>

export const AlertDialogDescription = <T extends ValidComponent = "p">(
  props: AlertDialogDescriptionProps<T>,
) => {
  const [, rest] = splitProps(props as AlertDialogDescriptionProps, ["class"])

  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      class={cx("text-[13px] leading-5 text-muted-foreground", props.class)}
      {...rest}
    />
  )
}

export type AlertDialogActionProps<T extends ValidComponent = "button"> =
  ComponentProps<typeof AlertDialogPrimitive.CloseButton<T>>

export const AlertDialogAction = <T extends ValidComponent = "button">(
  props: AlertDialogActionProps<T>,
) => {
  const [local, rest] = splitProps(props as AlertDialogActionProps, ["class", "children"])

  return (
    <AlertDialogPrimitive.CloseButton
      class={buttonVariants({
        class: props.class,
      })}
      {...rest}
    >
      <CapLabel>{local.children}</CapLabel>
    </AlertDialogPrimitive.CloseButton>
  )
}

export type AlertDialogCancelProps<T extends ValidComponent = "button"> =
  ComponentProps<typeof AlertDialogPrimitive.CloseButton<T>>

export const AlertDialogCancel = <T extends ValidComponent = "button">(
  props: AlertDialogCancelProps<T>,
) => {
  const [local, rest] = splitProps(props as AlertDialogCancelProps, ["class", "children"])

  return (
    <AlertDialogPrimitive.CloseButton
      class={buttonVariants({
        class: props.class,
        variant: "outline",
      })}
      {...rest}
    >
      <CapLabel>{local.children}</CapLabel>
    </AlertDialogPrimitive.CloseButton>
  )
}

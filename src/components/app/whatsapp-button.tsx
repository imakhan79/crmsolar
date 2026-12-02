"use client";

import { useMemo, useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { logWhatsApp } from "@/lib/actions/followups";
import { toWhatsAppNumber, WA_TEMPLATES, whatsAppUrl, type WaContext, type WaVars } from "@/lib/whatsapp";
import { toastResult } from "@/components/app/toast-result";
import { NativeSelect } from "@/components/app/native-select";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** WhatsApp's own green, kept only on the icon so the action is recognisable at a glance. */
const WA_GREEN = "text-[#25D366]";

/**
 * Opens a chat with the customer in WhatsApp (app or web) with a ready-made, editable message.
 * When `leadId` is given, the sent message is logged in the lead's activity history.
 */
export function WhatsAppButton({
  phone,
  vars,
  context,
  leadId,
  compact,
  className,
}: {
  phone: string | null | undefined;
  vars: WaVars;
  context: WaContext;
  leadId?: string;
  compact?: boolean;
  className?: string;
}) {
  const number = toWhatsAppNumber(phone);
  const templates = useMemo(() => WA_TEMPLATES.filter((t) => t.context === context), [context]);
  const [open, setOpen] = useState(false);
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [message, setMessage] = useState("");

  function openDialog() {
    const t = templates.find((x) => x.id === templateId) ?? templates[0];
    setMessage(t ? t.build(vars) : "");
    setOpen(true);
  }

  function pick(id: string) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    if (t) setMessage(t.build(vars));
  }

  function send() {
    if (!number || !message.trim()) return;
    window.open(whatsAppUrl(number, message.trim()), "_blank", "noopener,noreferrer");
    const label = templates.find((t) => t.id === templateId)?.label ?? "Message";
    if (leadId) {
      logWhatsApp(leadId, label, message.trim()).then((res) => {
        if (!res.ok) toastResult(res);
      });
    }
    setOpen(false);
  }

  const stop = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
  };

  return (
    <>
      {compact ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`WhatsApp ${vars.name}`}
          title={number ? `WhatsApp ${vars.name}` : "No valid phone number for WhatsApp"}
          disabled={!number}
          onClick={openDialog}
          className={className}
          {...stop}
        >
          <MessageCircle className={cn(WA_GREEN)} />
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={!number}
          title={number ? undefined : "No valid phone number for WhatsApp"}
          onClick={openDialog}
          className={className}
          {...stop}
        >
          <MessageCircle className={WA_GREEN} /> WhatsApp
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg" {...stop}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageCircle className={cn("size-5", WA_GREEN)} /> WhatsApp {vars.name}
            </DialogTitle>
            <DialogDescription>
              +{number} · opens WhatsApp with this message ready. Edit it, then press send in WhatsApp.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Field label="Message" htmlFor="wa-template">
              <NativeSelect id="wa-template" value={templateId} onChange={(e) => pick(e.target.value)}>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </NativeSelect>
            </Field>
            <Textarea
              aria-label="Message text"
              rows={9}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="text-sm"
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">{leadId ? "Saved to the lead's activity history." : ""}</p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="button" onClick={send} disabled={!message.trim()}>
                  <Send /> Open WhatsApp
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

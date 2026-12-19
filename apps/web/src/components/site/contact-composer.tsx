"use client";

import { Mail, MessageCircle } from "lucide-react";
import { useId, useState } from "react";

import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** The message as it leaves: who it is from, then what they wrote. */
export function composed(name: string, shop: string, message: string): string {
  const from = [name.trim(), shop.trim()].filter(Boolean).join(", ");
  return [from && `From ${from}.`, message.trim()].filter(Boolean).join("\n\n");
}

/**
 * A message started on the page and sent from the visitor's own WhatsApp or
 * email. Nothing is posted to Omari, so there is nothing here to store,
 * guard against robots, or lose.
 *
 * ponytail: no inbox on the server. Add one (and a console page) when
 * messages need tracking rather than answering.
 */
export function ContactComposer({
  email,
  whatsapp,
}: {
  email: string;
  whatsapp: string;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [shop, setShop] = useState("");
  const [message, setMessage] = useState("");
  const text = encodeURIComponent(composed(name, shop, message));
  const ready = message.trim().length > 0;
  const links = [
    {
      className: "site-btn-primary",
      href: `https://wa.me/${whatsapp}?text=${text}`,
      icon: MessageCircle,
      label: "Send by WhatsApp",
    },
    {
      className: "site-btn-line",
      href: `mailto:${email}?subject=${encodeURIComponent("A question about Omari")}&body=${text}`,
      icon: Mail,
      label: "Send by email",
    },
  ];
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${id}-name`}>Your name</FieldLabel>
          <Input
            id={`${id}-name`}
            autoComplete="name"
            placeholder="Adwoa Mensah"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-shop`}>Your shop</FieldLabel>
          <Input
            id={`${id}-shop`}
            autoComplete="organization"
            placeholder="Adwoa's Provisions, Makola"
            value={shop}
            onChange={(event) => {
              setShop(event.target.value);
            }}
          />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-message`}>How can we help?</FieldLabel>
        <Textarea
          id={`${id}-message`}
          rows={5}
          placeholder="I sell provisions at Makola and want to take MoMo at my counter. How do I start?"
          value={message}
          onChange={(event) => {
            setMessage(event.target.value);
          }}
        />
      </Field>
      <div className="flex flex-wrap gap-3">
        {links.map(({ className, href, icon: Icon, label }) => (
          <a
            key={label}
            href={ready ? href : undefined}
            aria-disabled={ready ? undefined : true}
            target="_blank"
            rel="noreferrer"
            className={`site-btn ${className} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
          >
            <Icon aria-hidden className="size-4" />
            {label}
          </a>
        ))}
      </div>
      {ready ? null : (
        <p className="text-sm text-muted-foreground">
          Write your message first.
        </p>
      )}
    </div>
  );
}

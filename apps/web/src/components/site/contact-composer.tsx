"use client";

import { type ReactNode, useState } from "react";

import { SelectField } from "@/components/ui/select-field";

/** The message as it leaves: who it is from, what it is about, what they wrote. */
export function composed(
  name: string,
  shop: string,
  message: string,
  phone = "",
  topic = "",
): string {
  const from = [name.trim(), shop.trim(), phone.trim()]
    .filter(Boolean)
    .join(", ");
  return [from && `From ${from}.`, topic && `About: ${topic}.`, message.trim()]
    .filter(Boolean)
    .join("\n\n");
}

const TOPICS = [
  "Starting with Omari",
  "Help at the counter",
  "Plans and prices",
  "Something else",
];

function Labelled({ children, label }: { children: ReactNode; label: string }) {
  return (
    <label className="site-label">
      {label}
      {children}
    </label>
  );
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
  narrow = false,
  whatsapp,
}: {
  email: string;
  /** In a side column: one field to a row. */
  narrow?: boolean;
  whatsapp: string;
}) {
  const [name, setName] = useState("");
  const [shop, setShop] = useState("");
  const [phone, setPhone] = useState("");
  const [topic, setTopic] = useState(TOPICS[0] ?? "");
  const [message, setMessage] = useState("");
  const text = encodeURIComponent(composed(name, shop, message, phone, topic));
  const ready = message.trim().length > 0;
  const links = [
    {
      href: `https://wa.me/${whatsapp}?text=${text}`,
      label: "Send by WhatsApp",
    },
    {
      href: `mailto:${email}?subject=${encodeURIComponent("A question about Omari")}&body=${text}`,
      label: "Send by email",
    },
  ];
  return (
    <div
      className={`grid gap-x-8.5 gap-y-8 ${narrow ? "!gap-y-5" : "sm:grid-cols-2"}`}
    >
      <Labelled label="Your name">
        <input
          autoComplete="name"
          placeholder="Adwoa Mensah"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </Labelled>
      <Labelled label="Your phone number">
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="024 123 4567"
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
      </Labelled>
      <Labelled label="Your shop">
        <input
          autoComplete="organization"
          placeholder="Adwoa's Provisions, Makola"
          value={shop}
          onChange={(event) => {
            setShop(event.target.value);
          }}
        />
      </Labelled>
      <Labelled label="What is it about?">
        <SelectField value={topic} onChange={setTopic}>
          {TOPICS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </SelectField>
      </Labelled>
      <div className={narrow ? "" : "sm:col-span-2"}>
        <Labelled label="Your message (required)">
          <textarea
            rows={5}
            placeholder="I sell provisions at Makola and want to take MoMo at my counter. How do I start?"
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
            }}
          />
        </Labelled>
      </div>
      <div
        className={`flex flex-wrap items-center gap-3 ${narrow ? "" : "max-sm:justify-center sm:col-span-2"}`}
      >
        {links.map(({ href, label }) => (
          <a
            key={label}
            href={ready ? href : undefined}
            aria-disabled={ready ? undefined : true}
            target="_blank"
            rel="noreferrer"
            className="site-btn site-btn-sm"
          >
            {label}
          </a>
        ))}
        {ready ? null : (
          <p className="text-sm text-[#5f5b53]">Write your message first.</p>
        )}
      </div>
    </div>
  );
}

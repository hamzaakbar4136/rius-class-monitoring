"use client";

import { useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";
import guide from "./guide.json";

const pages: Record<string, typeof guide.common> = guide;

export default function PageHelp() {
  const path = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState(path);
  const {title, intro, items} = pages[selected] || pages.common;
  return (
    <>
      <button
        type="button"
        className="help-button"
        onClick={() => {
          setSelected(path);
          dialog.current?.showModal();
        }}
      >
        <CircleHelp size={17} /> Help
      </button>
      <dialog className="page-help" ref={dialog} aria-labelledby="help-title">
        <div className="spread">
          <select aria-label="Guide page" value={selected} onChange={(e) => setSelected(e.target.value)}>
            {Object.entries(pages).map(([url, {title:name}]) => (
              <option key={url} value={url}>
                {name}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        <article key={selected}>
          <h2 id="help-title">{title}</h2>
          <p>{intro}</p>
          {items.map(([label, body]) => (
            <section key={label}>
              <h3>{label}</h3>
              <p>{body}</p>
            </section>
          ))}
        </article>
      </dialog>
    </>
  );
}

"use client";

import React, { useMemo, useRef, useState } from "react";
import { Search, Clock } from "lucide-react";

/**
 * WhatsApp-style emoji picker with categorized sections and search.
 * Zero external deps — curated common sets per category.
 */

const CATEGORIES: { key: string; label: string; icon: string; emojis: string[] }[] = [
  {
    key: "smileys",
    label: "Smileys & People",
    icon: "😀",
    emojis: [
      "😀","😃","😄","😁","😆","😅","🤣","😂","🙂","🙃","😉","😊","😇","🥰","😍","🤩",
      "😘","😗","😚","😙","🥲","😋","😛","😜","🤪","😝","🤑","🤗","🤭","🤫","🤔","🤐",
      "🤨","😐","😑","😶","😏","😒","🙄","😬","🤥","😌","😔","😪","🤤","😴","😷","🤒",
      "🤕","🤢","🤮","🤧","🥵","🥶","🥴","😵","🤯","🤠","🥳","🥸","😎","🤓","🧐","😕",
      "😟","🙁","😮","😯","😲","😳","🥺","😦","😧","😨","😰","😥","😢","😭","😱","😖",
      "😣","😞","😓","😩","😫","🥱","😤","😡","😠","🤬","😈","👿","💀","💩","🤡","👹",
      "👺","👻","👽","🤖","😺","😸","😹","😻","😼","😽","🙀","😿","😾","🙈","🙉","🙊",
      "👋","🤚","🖐","✋","🖖","👌","🤌","🤏","✌️","🤞","🤟","🤘","🤙","👈","👉","👆",
      "👇","☝️","👍","👎","✊","👊","🤛","🤜","👏","🙌","👐","🤲","🤝","🙏","💪","🦾",
      "✍️","💅","🤳","👀","👁","👅","👄","👶","🧒","👦","👧","🧑","👱","👨","🧔","👩",
      "🧓","👴","👵","🙍","🙎","🙅","🙆","💁","🙋","🧏","🙇","🤦","🤷","👮","🕵","💂",
      "🥷","👷","🤴","👸","👳","👲","🧕","🤵","👰","🤰","🤱","👼","🎅","🤶","🦸","🦹",
    ],
  },
  {
    key: "animals",
    label: "Animals & Nature",
    icon: "🐱",
    emojis: [
      "🐶","🐱","🐭","🐹","🐰","🦊","🐻","🐼","🐨","🐯","🦁","🐮","🐷","🐸","🐵","🐒",
      "🦆","🐔","🐧","🐦","🐤","🐣","🐥","🦉","🦇","🐺","🐗","🐴","🦄","🐝","🐛","🦋",
      "🐌","🐞","🐜","🕷","🦂","🐢","🐍","🦎","🦖","🦕","🐙","🦑","🦐","🦞","🦀","🐡",
      "🐠","🐟","🐬","🐳","🐋","🦈","🐊","🐅","🐆","🦓","🦍","🐘","🦛","🦏","🐪","🐫",
      "🦒","🦘","🐃","🐂","🐄","🐎","🐖","🐏","🐑","🦙","🐐","🦌","🐕","🐩","🐈","🐓",
      "🦃","🦚","🦜","🦢","🦩","🕊","🐇","🦝","🦨","🦡","🦫","🦦","🦥","🐁","🐀","🐿",
      "🦔","🐾","🐉","🐲","🌵","🎄","🌲","🌳","🌴","🌱","🌿","☘️","🍀","🎋","🍃","🍂",
      "🍁","🍄","🐚","🌾","💐","🌷","🌹","🥀","🌺","🌸","🌼","🌻","🌞","🌝","🌛","🌜",
      "🌚","🌕","🌖","🌗","🌘","🌑","🌒","🌓","🌔","🌙","🪐","💫","⭐️","🌟","✨","⚡️",
      "☄️","💥","🔥","🌪","🌈","☀️","🌤","⛅️","🌥","☁️","🌦","🌧","⛈","🌩","🌨","❄️",
      "☃️","⛄️","🌬","💨","💧","💦","🌊","🌫","☔️","☂️",
    ],
  },
  {
    key: "food",
    label: "Food & Drink",
    icon: "🍔",
    emojis: [
      "🍏","🍎","🍐","🍊","🍋","🍌","🍉","🍇","🍓","🫐","🍈","🍒","🍑","🥭","🍍","🥥",
      "🥝","🍅","🍆","🥑","🥦","🥬","🥒","🌶","🌽","🥕","🧄","🧅","🥔","🍠","🥐","🥯",
      "🍞","🥖","🥨","🧀","🥚","🍳","🧈","🥞","🧇","🥓","🥩","🍗","🍖","🌭","🍔","🍟",
      "🍕","🥪","🥙","🧆","🌮","🌯","🫔","🥗","🥘","🫕","🥫","🍝","🍜","🍲","🍛","🍣",
      "🍱","🥟","🦪","🍤","🍙","🍚","🍘","🍥","🥠","🥮","🍢","🍡","🍧","🍨","🍦","🥧",
      "🧁","🍰","🎂","🍮","🍭","🍬","🍫","🍿","🍩","🍪","🌰","🥜","🍯","🥛","🍼","☕️",
      "🫖","🍵","🍶","🍾","🍷","🍸","🍹","🍺","🍻","🥂","🥃","🥤","🧋","🧃","🧉","🥢",
      "🍽","🍴","🥄","🔪","🫙","🫗",
    ],
  },
  {
    key: "activity",
    label: "Activity",
    icon: "⚽️",
    emojis: [
      "⚽️","🏀","🏈","⚾️","🥎","🎾","🏐","🏉","🥏","🎱","🪀","🏓","🏸","🥊","🥋","🎽",
      "⛸","🥌","🎿","⛷","🏂","🪂","🏋️","🤼","🤸","⛹️","🤺","🤾","🏌️","🏇","🧘","🏄️",
      "🏊️","🤽","🚣","🧗","🚵","🚴","🏆","🥇","🥈","🥉","🏅","🎖","🎗","🎫","🎟","🎪",
      "🤹","🎭","🩰","🎨","🎬","🎤","🎧","🎼","🎹","🥁","🎷","🎺","🎸","🪕","🎻","♟",
      "🎯","🎳","🎮","🎰","🧩",
    ],
  },
  {
    key: "travel",
    label: "Travel & Places",
    icon: "✈️",
    emojis: [
      "🚗","🚕","🚙","🚌","🚎","🏎","🚓","🚑","🚒","🚐","🛻","🚚","🚛","🚜","🦯","🦽",
      "🦼","🛴","🚲","🛵","🏍","🛺","🚨","🚔","🚍","🚘","🚖","🚡","🚠","🚟","🚃","🚋",
      "🚞","🚝","🚄","🚅","🚈","🚂","🚆","🚇","🚊","🚉","✈️","🛫","🛬","🛩","💺","🛰",
      "🚀","🛸","🚁","🛶","⛵️","🚤","🛥","🛳","⛴","🚢","⚓️","⛽️","🚧","🚦","🚥","🚏",
      "🗺","🗿","🗽","🗼","🏰","🏯","🏟","🎡","🎢","🎠","⛲️","⛱","🏖","🏝","🏜","🌋",
      "⛰","🏔","🗻","🏕","⛺️","🏠","🏡","🏘","🏚","🏗","🏭","🏢","🏬","🏣","🏤","🏥",
      "🏦","🏨","🏪","🏫","🏩","💒","🏛","⛪️","🕌","🛕","🕍","🕋","⛩",
    ],
  },
  {
    key: "objects",
    label: "Objects",
    icon: "💡",
    emojis: [
      "⌚️","📱","📲","💻","⌨️","🖥","🖨","🖱","🖲","🕹","🗜","💽","💾","💿","📀","📼",
      "📷","📸","📹","🎥","📽","🎞","📞","☎️","📟","📠","📺","📻","🎙","🎚","🎛","🧭",
      "⏱","⏲","⏰","🕰","⌛️","⏳","📡","🔋","🪫","🔌","💡","🔦","🕯","🪔","🧯","🛢",
      "💸","💵","💴","💶","💷","🪙","💰","💳","💎","⚖️","🪜","🧰","🪛","🔧","🔨","⚒",
      "🛠","⛏","🪚","🔩","⚙️","🪤","🧱","⛓","🧲","🔫","💣","🧨","🪓","🗡","⚔️","🛡",
      "🚬","⚰️","🪦","⚱️","🏺","🔮","📿","🧿","💈","⚗️","🔭","🔬","🕳","🩹","🩺","💊",
      "💉","🩸","🧬","🦠","🧫","🧪","🌡","🧹","🪠","🧺","🧻","🚽","🚰","🚿","🛁","🛀",
      "🪥","🪒","🧼","🪣","🧽","🧴","🛎","🔑","🗝","🚪","🪑","🛋","🛏","🧸","🪆","🖼",
      "🪞","🪟","🛍","🛒","🎁","🎈","🎏","🎀","🎊","🎉","🎎","🏮","🎐","🧧","✉️","📩",
      "📨","📧","💌","📥","📤","📦","🏷","🪧","📪","📫","📬","📭","📮","📯","📜","📃",
      "📄","📑","🧾","📊","📈","📉","🗒","🗓","📆","📅","🗃","🗳","🗄","📋","📁","📂",
      "🗂","🗞","📰","📓","📔","📒","📕","📗","📘","📙","📚","📖","🔖","🧷","🔗","📎",
      "🖇","📐","📏","🧮","📌","📍","✂️","🖊","🖋","✒️","🖌","🖍","📝","✏️","🔍","🔎",
      "🔏","🔐","🔒","🔓",
    ],
  },
  {
    key: "symbols",
    label: "Symbols",
    icon: "❤️",
    emojis: [
      "❤️","🧡","💛","💚","💙","💜","🖤","🤍","🤎","💔","❣️","💕","💞","💓","💗","💖",
      "💘","💝","💟","☮️","✝️","☪️","🕉","☸️","✡️","🔯","🕎","☯️","☦️","🛐","⛎","♈️",
      "♉️","♊️","♋️","♌️","♍️","♎️","♏️","♐️","♑️","♒️","♓️","🆔","⚛️","🉑","☢️","☣️",
      "📴","📳","🈶","🈚️","🈸","🈺","🈷️","✴️","🆚","💮","🉐","㊙️","㊗️","🈴","🈵","🈹",
      "🈲","🅰️","🅱️","🆎","🆑","🅾️","🆘","❌","⭕️","🛑","⛔️","📛","🚫","💯","💢","♨️",
      "🚷","🚯","🚳","🚱","🔞","📵","🚭","❗️","❕","❓","❔","‼️","⁉️","🔅","🔆","〽️",
      "⚠️","🚸","🔱","⚜️","🔰","♻️","✅","🈯️","💹","❇️","✳️","❎","🌐","💠","Ⓜ️","🌀",
      "💤","🏧","🚾","♿️","🅿️","🈳","🈂️","🛂","🛃","🛄","🛅","🚹","🚺","🚼","🚻",
      "🔁","🔂","🔄","🔃","🔹","🔸","🔺","🔻","🔴","🟠","🟡","🟢","🔵","🟣","⚫️","⚪️",
      "🟤",
    ],
  },
  {
    key: "flags",
    label: "Flags",
    icon: "🏁",
    emojis: [
      "🏁","🚩","🎌","🏴","🏳️","🏳️‍🌈","🏴‍☠️","🇮🇳","🇺🇸","🇬🇧","🇦🇪","🇸🇬","🇦🇺","🇨🇦","🇩🇪","🇫🇷",
      "🇮🇹","🇯🇵","🇰🇷","🇧🇷","🇿🇦","🇷🇺","🇨🇳","🇲🇾","🇹🇭","🇵🇭","🇮🇩","🇳🇿","🇲🇽","🇪🇸","🇵🇹","🇳🇱",
    ],
  },
];

const QUICK_REACTIONS = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🙏", "🔥"];

export const QUICK_EMOJIS = QUICK_REACTIONS;

export default function EmojiPicker({
  onSelect,
  onClose,
  compact = false,
}: {
  onSelect: (emoji: string) => void;
  onClose?: () => void;
  compact?: boolean;
}) {
  const [activeCat, setActiveCat] = useState(CATEGORIES[0].key);
  const [search, setSearch] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    if (!search.trim()) return null;
    const term = search.trim().toLowerCase();
    const all = CATEGORIES.flatMap((c) => c.emojis);
    return Array.from(new Set(all.filter((e) => e === term || e.includes(term)))).slice(0, 60);
  }, [search]);

  const active = CATEGORIES.find((c) => c.key === activeCat) || CATEGORIES[0];

  const handleSelect = (e: string) => {
    setRecent((r) => [e, ...r.filter((x) => x !== e)].slice(0, 18));
    onSelect(e);
  };

  return (
    <div
      className={`flex flex-col rounded-2xl border border-border bg-popover shadow-xl overflow-hidden ${
        compact ? "w-72" : "w-80"
      }`}
      style={{ height: 340 }}
    >
      {/* Search */}
      <div className="p-2 border-b border-border flex items-center gap-2">
        <Search className="h-4 w-4 text-muted-foreground shrink-0" />
        <input
          ref={searchRef}
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search emoji…"
          className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        {onClose && (
          <button
            onClick={onClose}
            className="text-xs text-muted-foreground hover:text-foreground shrink-0"
          >
            Esc
          </button>
        )}
      </div>

      {/* Recent strip */}
      {recent.length > 0 && !search && (
        <div className="px-3 pt-2 pb-1 border-b border-border/60">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
            <Clock className="h-3 w-3" /> Recent
          </div>
          <div className="flex flex-wrap gap-0.5">
            {recent.map((e, i) => (
              <button
                key={`${e}-${i}`}
                onClick={() => handleSelect(e)}
                className="h-8 w-8 text-xl rounded-lg hover:bg-muted transition-colors"
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {filtered ? (
          <div className="flex flex-wrap gap-0.5">
            {filtered.length === 0 && (
              <p className="text-xs text-muted-foreground p-2">No emoji found</p>
            )}
            {filtered.map((e, i) => (
              <button
                key={`${e}-${i}`}
                onClick={() => handleSelect(e)}
                className="h-8 w-8 text-xl rounded-lg hover:bg-muted transition-colors"
              >
                {e}
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              {active.label}
            </div>
            <div className="flex flex-wrap gap-0.5">
              {active.emojis.map((e, i) => (
                <button
                  key={`${e}-${i}`}
                  onClick={() => handleSelect(e)}
                  className="h-8 w-8 text-xl rounded-lg hover:bg-muted transition-colors"
                  title={e}
                >
                  {e}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Category tabs */}
      <div className="flex items-center gap-0.5 px-2 py-1.5 border-t border-border bg-muted/40 overflow-x-auto">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            onClick={() => {
              setActiveCat(c.key);
              setSearch("");
            }}
            className={`h-7 w-7 text-base rounded-lg shrink-0 transition-colors ${
              activeCat === c.key && !search
                ? "bg-primary/15 ring-1 ring-primary/40"
                : "hover:bg-muted"
            }`}
            title={c.label}
          >
            {c.icon}
          </button>
        ))}
      </div>
    </div>
  );
}

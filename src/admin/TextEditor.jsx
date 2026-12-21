import { TextStyle } from "@tiptap/extension-text-style";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  PiArrowClockwise,
  PiArrowCounterClockwise,
  PiTextB,
  PiTextItalic,
  PiTextUnderline,
} from "react-icons/pi";
import { SIZES } from "../../server/messageOptions";
import { docFromLines, linesFromDoc } from "./messageDraft";

const COLORS = {
  "#ffffff": "White",
  "#1c1917": "Black",
  "#ffd700": "Gold",
  "#ff5a67": "Red",
  "#ff9ecb": "Pink",
  "#8be28f": "Green",
  "#8ccbff": "Blue",
};

// Colour and size on a piece of text. Read back only from our own attributes,
// so text pasted from elsewhere doesn't bring its styles along.
const Look = TextStyle.extend({
  parseHTML: () => [{ tag: "span[data-color]" }, { tag: "span[data-size]" }],
  addAttributes: () => ({
    color: {
      default: null,
      parseHTML: (el) => el.getAttribute("data-color"),
      renderHTML: ({ color }) =>
        color ? { "data-color": color, style: `color: ${color}` } : {},
    },
    size: {
      default: null,
      parseHTML: (el) => el.getAttribute("data-size"),
      renderHTML: ({ size }) => (size ? { "data-size": size, class: `message-${size}` } : {}),
    },
  }),
});

// Only what the screen can draw.
const EXTENSIONS = [
  StarterKit.configure({
    blockquote: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    hardBreak: false,
    heading: false,
    horizontalRule: false,
    link: false,
    listItem: false,
    listKeymap: false,
    orderedList: false,
    strike: false,
    trailingNode: false,
  }),
  Look,
];

const EDITOR_COLORS = {
  none: "bg-stone-800 text-white",
  dark: "bg-stone-950 text-white",
  light: "bg-white text-stone-900",
  red: "bg-[#b01c2c] text-white",
};

function ToolButton({ label, icon: Icon, active, ...props }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(event) => event.preventDefault()} // keeps the text selected
      className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-lg transition-colors focus-visible:outline-2 focus-visible:outline-accent-strong disabled:cursor-default disabled:opacity-40 ${
        active ? "bg-accent-soft text-accent-strong" : "text-ink hover:bg-line"
      }`}
      {...props}
    >
      <Icon aria-hidden="true" />
    </button>
  );
}

const Divider = () => <span className="mx-1 h-5 w-px bg-line-strong" />;

function Toolbar({ editor }) {
  const now = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      color: e.getAttributes("textStyle").color ?? "",
      size: e.getAttributes("textStyle").size ?? "",
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const run = () => editor.chain().focus();
  const setLook = (look) => run().setMark("textStyle", look).removeEmptyTextStyle().run();

  return (
    <div
      role="toolbar"
      aria-label="Text style"
      className="flex flex-wrap items-center gap-0.5 border-b border-line bg-raised px-2 py-1.5"
    >
      <ToolButton label="Bold" icon={PiTextB} active={now.bold} onClick={() => run().toggleBold().run()} />
      <ToolButton label="Italic" icon={PiTextItalic} active={now.italic} onClick={() => run().toggleItalic().run()} />
      <ToolButton label="Underline" icon={PiTextUnderline} active={now.underline} onClick={() => run().toggleUnderline().run()} />
      <Divider />
      <select
        aria-label="Text size"
        value={now.size}
        onChange={(event) => setLook({ size: event.target.value || null })}
        className="h-8 cursor-pointer rounded-md bg-transparent px-1.5 text-[13px] font-medium text-ink hover:bg-line focus-visible:outline-2 focus-visible:outline-accent-strong"
      >
        <option value="">Normal size</option>
        {Object.entries(SIZES).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <Divider />
      {Object.entries(COLORS).map(([color, name]) => (
        <button
          key={color}
          type="button"
          title={name}
          aria-label={`${name} text`}
          aria-pressed={now.color === color}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setLook({ color: now.color === color ? null : color })}
          className={`m-1 h-5 w-5 cursor-pointer rounded-full border border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-strong ${
            now.color === color ? "ring-2 ring-accent-strong ring-offset-2 ring-offset-raised" : ""
          }`}
          style={{ backgroundColor: color }}
        />
      ))}
      <input
        type="color"
        title="Any colour"
        aria-label="Any colour"
        value={now.color || "#ffffff"}
        onChange={(event) => setLook({ color: event.target.value })}
        className="h-7 w-8 cursor-pointer bg-transparent"
      />
      <span className="ml-auto flex">
        <ToolButton label="Undo" icon={PiArrowCounterClockwise} disabled={!now.canUndo} onClick={() => run().undo().run()} />
        <ToolButton label="Redo" icon={PiArrowClockwise} disabled={!now.canRedo} onClick={() => run().redo().run()} />
      </span>
    </div>
  );
}

/* The words of a message, with their styles. `initialLines` is only read when
   the editor opens; `onChange` gets the new lines. */
export default function TextEditor({ initialLines, look, onChange }) {
  const editor = useEditor({
    extensions: EXTENSIONS,
    content: docFromLines(initialLines),
    onUpdate: ({ editor: e }) => onChange(linesFromDoc(e.getJSON())),
    editorProps: { attributes: { "aria-label": "Message", role: "textbox" } },
  });

  return (
    <div className="message-editor overflow-hidden rounded-lg border border-line-strong focus-within:border-accent-strong focus-within:ring-1 focus-within:ring-accent-strong">
      <Toolbar editor={editor} />
      <div
        data-font={look.font}
        className={EDITOR_COLORS[look.background]}
        style={{ textAlign: look.align }}
      >
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

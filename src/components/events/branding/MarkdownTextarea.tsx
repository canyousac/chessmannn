/**
 * Live-formatting editor for event About / Terms. Formatting appears as the
 * organizer types (input rules), while the stored value stays Markdown so the
 * public page, database and save flow are unchanged.
 */
import { Fragment, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Bold from "@tiptap/extension-bold";
import Italic from "@tiptap/extension-italic";
import { markInputRule, markPasteRule } from "@tiptap/core";
import {
  Bold as BoldIcon,
  Code,
  Italic as ItalicIcon,
  List,
  ListOrdered,
  Quote,
  SquareCode,
  Strikethrough,
  Check,
  Info,
} from "lucide-react";
import { docToMarkdown, markdownToDoc, type DocNode } from "@/lib/markdown/editorDoc";

import { EventMarkdown } from "@/lib/markdown/eventMarkdown";
import { Button } from "@/components/ui/button";

// Custom convention: *text* and **text** are bold; only _text_ is italic.
const SINGLE_STAR = /(?:^|\s)(\*(?!\s)([^*]+?)(?<!\s)\*)$/;
const SINGLE_STAR_PASTE = /(?:^|\s)(\*(?!\s)([^*]+?)(?<!\s)\*)/g;
const DOUBLE_STAR = /(?:^|\s)(\*\*(?!\s)([^*]+?)(?<!\s)\*\*)$/;
const DOUBLE_STAR_PASTE = /(?:^|\s)(\*\*(?!\s)([^*]+?)(?<!\s)\*\*)/g;
const UNDERSCORE = /(?:^|\s)(_(?!\s)([^_]+?)(?<!\s)_)$/;
const UNDERSCORE_PASTE = /(?:^|\s)(_(?!\s)([^_]+?)(?<!\s)_)/g;

const EventBold = Bold.extend({
  addInputRules() {
    return [
      markInputRule({ find: DOUBLE_STAR, type: this.type }),
      markInputRule({ find: SINGLE_STAR, type: this.type }),
    ];
  },
  addPasteRules() {
    return [
      markPasteRule({ find: DOUBLE_STAR_PASTE, type: this.type }),
      markPasteRule({ find: SINGLE_STAR_PASTE, type: this.type }),
    ];
  },
});

const EventItalic = Italic.extend({
  addInputRules() {
    return [markInputRule({ find: UNDERSCORE, type: this.type })];
  },
  addPasteRules() {
    return [markPasteRule({ find: UNDERSCORE_PASTE, type: this.type })];
  },
});

export const eventEditorExtensions = [
  StarterKit.configure({
    bold: false,
    italic: false,
    link: false,
    underline: false,
    horizontalRule: false,
    heading: { levels: [1, 2, 3] },
  }),
  EventBold,
  EventItalic,
];

const TOOLS: {
  label: string;
  Icon: typeof BoldIcon;
  run: (e: Editor) => void;
  active: (e: Editor) => boolean;
}[] = [
  {
    label: "Bold",
    Icon: BoldIcon,
    run: (e) => e.chain().focus().toggleBold().run(),
    active: (e) => e.isActive("bold"),
  },
  {
    label: "Italic",
    Icon: ItalicIcon,
    run: (e) => e.chain().focus().toggleItalic().run(),
    active: (e) => e.isActive("italic"),
  },
  {
    label: "Strikethrough",
    Icon: Strikethrough,
    run: (e) => e.chain().focus().toggleStrike().run(),
    active: (e) => e.isActive("strike"),
  },
  {
    label: "Inline code",
    Icon: Code,
    run: (e) => e.chain().focus().toggleCode().run(),
    active: (e) => e.isActive("code"),
  },
  {
    label: "Code block",
    Icon: SquareCode,
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    active: (e) => e.isActive("codeBlock"),
  },
  {
    label: "Blockquote",
    Icon: Quote,
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    active: (e) => e.isActive("blockquote"),
  },
  {
    label: "Bulleted list",
    Icon: List,
    run: (e) => e.chain().focus().toggleBulletList().run(),
    active: (e) => e.isActive("bulletList"),
  },
  {
    label: "Numbered list",
    Icon: ListOrdered,
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    active: (e) => e.isActive("orderedList"),
  },
];

export function MarkdownTextarea({
  id,
  value,
  onChange,
  className,
  contentReference = false,
  label,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  className: string;
  contentReference?: boolean;
  label?: string;
  placeholder?: string;
}) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [needsMore, setNeedsMore] = useState(false);
  const lastEmitted = useRef(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const editor = useEditor({
    immediatelyRender: false,
    extensions: eventEditorExtensions,
    content: markdownToDoc(value),
    editorProps: {
      attributes: {
        id,
        role: "textbox",
        "aria-multiline": "true",
        class: "md-content md-live",
        ...(label ? { "aria-label": label } : {}),
        ...(placeholder ? { "data-placeholder": placeholder } : {}),
      },
    },
    onUpdate: ({ editor: e }) => {
      const md = docToMarkdown(e.getJSON() as DocNode);
      lastEmitted.current = md;
      onChangeRef.current(md);
    },
  });

  // Only resync when the value changes from outside (cancel, reload) — never per keystroke.
  useEffect(() => {
    if (!editor || value === lastEmitted.current) return;
    lastEmitted.current = value;
    editor.commands.setContent(markdownToDoc(value), { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    if (!contentReference) return;
    const element = measureRef.current?.firstElementChild;
    if (!(element instanceof HTMLElement)) return;
    const measure = () => setNeedsMore(element.scrollHeight > element.clientHeight + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, [contentReference, value]);

  const editorState = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      characters: current?.getText().replace(/\u200b/g, "").length ?? 0,
      activeTools: TOOLS.map((tool) => (current ? tool.active(current) : false)),
    }),
  });
  const characters =
    editor?.getText().replace(/\u200b/g, "").length ?? editorState?.characters ?? 0;

  return (
    <div className="md-editor">
      <div
        className="md-toolbar"
        role="toolbar"
        aria-label={label ? `${label} formatting` : "Formatting"}
      >
        {TOOLS.map(({ label, Icon, run }, index) => (
          <Fragment key={label}>
            {contentReference && (index === 3 || index === 5) && (
              <span className="rd-content-separator" aria-hidden />
            )}
            <Button
              variant="ghost"
              size="icon"
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={editorState?.activeTools[index] ?? false}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor && run(editor)}
            >
              <Icon aria-hidden />
            </Button>
          </Fragment>
        ))}
      </div>
      <EditorContent editor={editor} className={`${className} md-live-frame overflow-y-auto`} />
      {contentReference ? (
        <>
          <div className="rd-content-footer">
            <span className="rd-content-count">{characters} characters</span>
            <span className={`rd-content-status${needsMore ? " more" : ""}`}>
              {!value.trim() || needsMore ? <Info aria-hidden /> : <Check aria-hidden />}
              {!value.trim()
                ? "Nothing shown yet"
                : needsMore
                  ? '"Read more" will appear'
                  : "Fits in four lines"}
            </span>
          </div>
          <div ref={measureRef} className="rd-content-measure" aria-hidden>
            <EventMarkdown source={value} className="rd-content-clamp" />
          </div>
        </>
      ) : (
        <span className="md-hint">Markdown supported</span>
      )}
    </div>
  );
}

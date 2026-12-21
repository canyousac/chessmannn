import { FileText } from "lucide-react";
import { MarkdownTextarea } from "@/components/events/branding/MarkdownTextarea";

export function RegistrationContentSection({
  about,
  terms,
  onAboutChange,
  onTermsChange,
}: {
  about: string;
  terms: string;
  onAboutChange: (value: string) => void;
  onTermsChange: (value: string) => void;
}) {
  return (
    <section className="card rd-content" aria-labelledby="registration-content-title">
      <div className="rd-content-header">
        <span className="rd-icon">
          <FileText aria-hidden />
        </span>
        <div>
          <h2 className="ct" id="registration-content-title">
            Content
          </h2>
          <p className="sub">
            The public page shows the first four lines of each. Longer text opens behind "Read
            more".
          </p>
        </div>
      </div>
      {[
        {
          id: "dB",
          label: "About the event",
          placeholder: "Tell players what this event is about.",
          value: about,
          onChange: onAboutChange,
        },
        {
          id: "dR",
          label: "Terms & conditions",
          placeholder: "Add the rules participants agree to.",
          value: terms,
          onChange: onTermsChange,
        },
      ].map((field) => (
        <div className="rd-content-editor" key={field.id}>
          <label htmlFor={field.id}>{field.label}</label>
          <MarkdownTextarea
            id={field.id}
            value={field.value}
            onChange={field.onChange}
            className="rd-content-surface"
            contentReference
            label={field.label}
            placeholder={field.placeholder}
          />
        </div>
      ))}
    </section>
  );
}

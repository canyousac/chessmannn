export function ChessManagerAISuggestions({
  questions,
  onSelect,
  disabled,
}: {
  questions: readonly string[];
  onSelect: (question: string) => void;
  disabled?: boolean;
}) {
  if (questions.length === 0) return null;
  return (
    <ul className="sa-chips" aria-label="Suggested questions">
      {questions.map((question) => (
        <li key={question}>
          <button type="button" disabled={disabled} onClick={() => onSelect(question)}>
            {question}
          </button>
        </li>
      ))}
    </ul>
  );
}

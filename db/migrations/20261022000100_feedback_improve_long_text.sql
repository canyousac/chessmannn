-- Feedback: improvement / free-comment questions become long written answers.
--
-- The app's starter form and every template now create these questions with
-- type 'long_text' (a big text area). Forms saved before that still hold the
-- old one-line box, so this flips them for organizers who already have a form.
--
-- Widening short_text -> long_text never invalidates stored answers: both are
-- plain text, long_text simply allows a longer reply. The organizer keeps full
-- control and can switch any question back with its "Question type" menu.
--
-- Run after 20261022000000_feedback_remove_versioning.sql.

update public.feedback_form_fields
set field_type = 'long_text'
where field_type = 'short_text'
  and (
    field_key in ('improve', 'anything_more', 'biggest_problem')
    or label ilike '%improve%'
    or label ilike '%anything more%'
    or label ilike '%biggest problem%'
  );

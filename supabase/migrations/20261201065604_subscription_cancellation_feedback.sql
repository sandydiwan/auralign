alter table public.subscriptions
  add column cancellation_reason text,
  add column cancellation_feedback text,
  add constraint subscriptions_cancellation_reason_check check (
    cancellation_reason in (
      'Too expensive',
      'Not using it enough',
      'Missing features I need',
      'Found another app',
      'Just taking a break'
    )
  ),
  add constraint subscriptions_cancellation_feedback_check check (
    char_length(btrim(cancellation_feedback)) between 1 and 1000
  );

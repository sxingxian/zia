# zia-send

Sends a picture and words together, as one message in WhatsApp and others. React Native's own `Share` sends only words on Android,
and `expo-sharing` only a file. The iPhone needs none of this: there `Share` takes both.

The other way round, `AddActivity` takes an event that another app wants to add to a calendar and opens Zia's new plan with it,
filled in (`src/plans/link.ts`). Someone still has to save it.

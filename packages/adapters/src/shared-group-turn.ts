/** A person's message in a group shared by several people, with their name in front. */
export function withAuthorName(text: string, name: string | undefined): string {
  return name ? `${name}: ${text}` : text;
}

/**
 * Said to a bot once per turn in a group several people share: who it is working for now, and,
 * when that person is not its owner, that the owner's own things stay out of reach.
 */
export function sharedGroupTurnNote(input: { guest: boolean; personName: string | undefined }) {
  const person = input.personName ? ` is ${input.personName}` : " wrote this message";
  const lines = [
    `This conversation is shared by several people; messages begin with the name of the person who wrote them. The person you are answering now${person}. Reply to them, and do not assume other people in the conversation asked for it.`,
  ];
  if (input.guest) {
    lines.push(
      "You are a guest here: the person you are answering is not your owner. You cannot use your owner's computer, files, memory, secrets, schedules, connected accounts or private chats, and you must not mention, guess or reveal any of them. Work only with the tools you are offered, which use this person's own accounts.",
    );
  }
  return lines.join(" ");
}

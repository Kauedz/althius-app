import { BRAZIL_STATES, COMPANY_PROFILE_PATH } from "@althius/contracts";
import { Button, NativeSelect, NativeSelectOption, Textarea } from "@althius/ui-web";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { useCnaeSynonyms } from "../lib/discovery/use-cnae-synonyms";
import type { BusinessAnswers } from "../lib/onboarding-profile";
import { profileWithAnswers } from "../lib/onboarding-profile";
import { rpc } from "../lib/rpc";
import { CnaePicker } from "../pages/accounts/discovery-filters";

/**
 * The two questions of the onboarding: what the company sells, and who buys it (their activity and where). The answers
 * go into the company profile the bots read, and the Discovery opens with them. Both may be left for later.
 */
export function BusinessQuestions({
  onDone,
}: {
  onDone: (answers: BusinessAnswers | null) => void;
}) {
  const { t } = useLingui();
  const fieldId = useId();
  const { data: synonyms } = useCnaeSynonyms();
  const [sells, setSells] = useState("");
  const [cnaes, setCnaes] = useState<string[]>([]);
  const [scope, setScope] = useState<"any" | "primary">("any");
  const [state, setState] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    const answers: BusinessAnswers = {
      sells,
      activities: cnaes.map((code) => ({
        code,
        title: synonyms?.activityByCode(code)?.title ?? code,
      })),
      state,
    };
    setSaving(true);
    try {
      const documents = await rpc.memory.list({ scope: "user" });
      const current = documents.find((document) => document.path === COMPANY_PROFILE_PATH);
      await rpc.memory.save({
        scope: "user",
        path: COMPANY_PROFILE_PATH,
        content: profileWithAnswers(current?.content ?? "", answers),
        ...(current ? { documentId: current.id, expectedRevision: current.revision } : {}),
      });
    } catch {
      // The profile can be finished with the bot later; the onboarding never stops here.
    } finally {
      setSaving(false);
    }
    onDone(answers);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h1 className="text-[32px] font-medium text-foreground">
        <Trans>Your business</Trans>
      </h1>
      <label
        htmlFor={`${fieldId}-sells`}
        className="mt-8 block text-sm font-medium text-foreground"
      >
        <Trans>What do you sell?</Trans>
      </label>
      <Textarea
        id={`${fieldId}-sells`}
        value={sells}
        onChange={(event) => setSells(event.target.value)}
        maxLength={300}
        rows={2}
        className="mt-2"
      />
      <p className="mt-6 text-sm font-medium text-foreground">
        <Trans>Who buys it?</Trans>
      </p>
      <div className="mt-2">
        <CnaePicker chosen={cnaes} scope={scope} onChange={setCnaes} onScope={setScope} />
      </div>
      <NativeSelect
        aria-label={t`State`}
        className="mt-3 w-full"
        value={state}
        onChange={(event) => setState(event.target.value)}
      >
        <NativeSelectOption value="">{t`All of Brazil`}</NativeSelectOption>
        {BRAZIL_STATES.map((item) => (
          <NativeSelectOption key={item.code} value={item.code}>
            {item.name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <div className="mt-8 flex gap-2">
        <Button type="submit" disabled={saving || (!sells.trim() && cnaes.length === 0)}>
          <Trans>Continue</Trans>
        </Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={() => onDone(null)}>
          <Trans>Skip</Trans>
        </Button>
      </div>
    </form>
  );
}

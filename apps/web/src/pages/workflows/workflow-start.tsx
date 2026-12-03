// Copiado do OpenBot (SHA 526becc): packages/ui/src/features/workflows/workflow-start.tsx
// (TemplateCard, WorkflowStart), traduzido de SolidJS para React. O botão é um <button> nativo com as mesmas
// classes do OpenBot, para manter o layout de cartão.
import { useLingui } from "@lingui/react/macro";
import { Plus } from "lucide-react";
import { useTemplateTexts } from "./workflow-template-texts";
import {
  TEMPLATE_THUMB,
  templateThumb,
  WORKFLOW_TEMPLATES,
  type WorkflowTemplate,
} from "./workflow-templates";

function TemplateCard(props: { template: WorkflowTemplate; onPick: () => void }) {
  const texts = useTemplateTexts();
  const thumb = templateThumb(props.template);
  return (
    <button
      type="button"
      className="wfc-start-card"
      onClick={props.onPick}
      data-testid={`workflow-template-${props.template.id}`}
    >
      <span className="wfc-start-thumb" aria-hidden="true">
        <svg
          className="wfc-start-svg"
          viewBox={`0 0 ${TEMPLATE_THUMB.width} ${TEMPLATE_THUMB.height}`}
          aria-hidden="true"
        >
          {thumb.links.map((line) => (
            <path key={line.id} className="wfc-start-link" d={line.d} />
          ))}
          {thumb.nodes.map((box) => (
            <rect
              key={box.id}
              className="wfc-start-node"
              data-kind={box.kind}
              x={box.x}
              y={box.y}
              width={box.width}
              height={box.height}
              rx={3}
            />
          ))}
        </svg>
      </span>
      <span className="wfc-start-text">
        <span className="wfc-start-name">{texts(props.template.title)}</span>
        <span className="wfc-start-brief">{texts(props.template.brief)}</span>
      </span>
    </button>
  );
}

export function WorkflowStart(props: {
  templates?: readonly WorkflowTemplate[];
  onTemplate: (template: WorkflowTemplate) => void;
  onBlank: () => void;
}) {
  const { t } = useLingui();
  const templates = props.templates ?? WORKFLOW_TEMPLATES;
  return (
    <div className="wfc-empty" data-wfc-portal data-testid="workflow-start">
      <h2 className="wfc-start-title">{t`Start from a template`}</h2>
      <div className="wfc-start-grid">
        {templates.map((template) => (
          <TemplateCard
            key={template.id}
            template={template}
            onPick={() => props.onTemplate(template)}
          />
        ))}
        <button
          type="button"
          className="wfc-start-card"
          onClick={props.onBlank}
          data-testid="workflow-start-blank"
        >
          <span className="wfc-start-thumb" aria-hidden="true">
            <span className="wfc-start-blank">
              <Plus aria-hidden="true" />
            </span>
          </span>
          <span className="wfc-start-text">
            <span className="wfc-start-name">{t`Blank canvas`}</span>
          </span>
        </button>
      </div>
    </div>
  );
}

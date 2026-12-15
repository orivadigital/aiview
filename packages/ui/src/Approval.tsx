import { formatPhrase, formatRiskReason } from '@aiview/engine';
import type { Command, PendingApproval, SessionView } from '@aiview/protocol';
import { useAiview } from './store';
import { t } from './strings';

interface Props {
  session: SessionView;
  approval: PendingApproval;
  onCommand(command: Command): void;
}

/**
 * The decision card. It sits outside the conversation on purpose and shows the
 * action as AIView measured it, not as the agent describes it: an agent cannot
 * talk its way past this card.
 */
export function ApprovalCard({ session, approval, onCommand }: Props) {
  const locale = useAiview((s) => s.locale);
  const lens = useAiview((s) => s.lens);
  const exact =
    approval.facts.find((fact) => fact.label === 'command')?.value ??
    JSON.stringify(approval.raw.input, null, 2);
  const tier = approval.risk.tier;

  return (
    <section className="av-approval" data-tier={tier} aria-live="assertive">
      <span className="av-eyebrow">
        {t(locale, 'approval.title', { agent: session.source.agent })}
      </span>
      <h2>{formatPhrase(approval.phrase, locale, 'now')}</h2>
      <p className="av-why">
        {tier >= 2 && <strong>{t(locale, `approval.tier.${tier as 2 | 3 | 4}`)}</strong>}
        {approval.risk.reasons.map((reason) => (
          <span key={reason}>{formatRiskReason(reason, locale)}</span>
        ))}
      </p>
      <details open={lens !== 'explorer'}>
        <summary>{t(locale, 'approval.exact')}</summary>
        <pre>{exact}</pre>
      </details>
      {session.capabilities.approve ? (
        <div className="av-actions">
          <button
            type="button"
            className="av-button"
            onClick={() =>
              onCommand({ type: 'deny', sessionId: session.id, approvalId: approval.approvalId })
            }
          >
            {t(locale, 'approval.deny')}
          </button>
          <button
            type="button"
            className="av-button av-primary"
            onClick={() =>
              onCommand({ type: 'approve', sessionId: session.id, approvalId: approval.approvalId })
            }
          >
            {t(locale, 'approval.allow')}
          </button>
        </div>
      ) : (
        <p className="av-readonly">
          {t(locale, 'approval.readonly', { agent: session.source.agent })}
        </p>
      )}
    </section>
  );
}

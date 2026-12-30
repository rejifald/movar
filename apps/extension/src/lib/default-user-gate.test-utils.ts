/**
 * The real conceal gate, as a default Ukrainian user meets it: candidates
 * uk/en/ru, enabled uk/en, franc on, `hide` mode. Suites that judge titles share
 * it so the hide predicate is always the product's own, never a copy.
 */
import { buildDeclaredClassifier, classifyBySnippet, getProfiles } from '@movar/lang-detect';
import type { LanguageCode } from '@movar/lang-detect';
import { francRung3Resolver } from '@movar/lang-detect/franc';
import type { PageContentModel } from '@movar/page-content/types';
import type { SnippetClassifier } from './content-conceal';
import { applyContentFilter } from './content-conceal';

// eslint-disable-next-line @typescript-eslint/require-await -- sync in-process classifier behind the async SnippetClassifier contract; nothing to await
const directClassify: SnippetClassifier = async (items, candidateCodes) => {
  const profiles = getProfiles([...candidateCodes]);
  const fuseDeclared = buildDeclaredClassifier(profiles);
  return items.map((it) =>
    it.declared === undefined
      ? classifyBySnippet(it.text, profiles, francRung3Resolver)
      : fuseDeclared(it.text, it.declared),
  );
};

/** Whether a card holding `text` is concealed for a default Ukrainian user. */
export async function concealedForDefaultUser(
  text: string,
  declaredLang?: LanguageCode,
): Promise<boolean> {
  const el = document.createElement('div');
  el.textContent = text;
  document.body.append(el);
  const model: PageContentModel = {
    extractor: 'test',
    nodes: [
      {
        el,
        kind: 'result',
        hideMode: 'hide',
        text,
        ...(declaredLang === undefined ? {} : { declaredLang }),
      },
    ],
  };
  const hits = await applyContentFilter(model, {
    candidateCodes: ['uk', 'en', 'ru'],
    enabled: new Set(['uk', 'en']),
    classify: directClassify,
    concealMode: 'hide',
  });
  return hits.length > 0;
}

---
type: adr
id: markerless-russian-titles
status: accepted
date: 2026-12-30
summary: Russian titles without a marker letter (ы, э, ъ, ё) often stay visible, because the word lists come from film subtitles and franc rarely clears its hide bar on a short title. Lowering that bar is not an option, since franc already hides a Ukrainian title today. Decision — add two curated evidence layers to the snippet classifier, Russian **word endings** and Russian **words**, read together in a new rung 2c that needs a lead of **two pieces**. Every entry passes a Ukrainian dictionary gate, with collisions on a named exception list. Quoted text does not count. franc stops hiding on its own and needs at least one piece behind it. Nothing ships until a labelled set of real titles shows no Ukrainian title newly hidden. Amends decisions 4–6 of [per-snippet-language-detection.md](./per-snippet-language-detection.md).
---

# Russian titles without marker letters: endings and words as evidence

## Implementation status (2026-12-30)

- **Release 1 (endings) is implemented.** `langtell` has rung 2c and the dictionary gate behind the
  opt-in `curatedEvidence` ([rejifald/langtell#45](https://github.com/rejifald/langtell/pull/45),
  released in 0.8.0). The verdict carries the net lead as `pieces`. Movar turns the option on in `MOVAR_CLASSIFY_OPTIONS`, and
  `clearsHideBar` in `content-conceal.ts` asks for a piece behind a franc verdict.
- **All seven candidate endings passed the gate.** Checked against every inflected form of a full
  Ukrainian dictionary, their exception lists hold 173 words for `-ая`, 99 for `-ой`, 17 for `-ость`,
  8 for `-яя`, 7 for `-ое`, and none for `-ие` and `-ция`.
- **The ship gate, against 1.11.0** on 233 Ukrainian and 220 Russian titles
  (`apps/extension/src/lib/real-title-conceal.test.ts`): no Ukrainian title is newly hidden, and the
  one hidden by franc alone is shown again. Hidden Russian titles go from 150 to 156: 10 newly hidden,
  4 shown again.
- **No card in the saved page fixtures changes.** One Russian question in a unit test does, «Для чего
  нужно реле напряжения?»: only franc recognised it.
- **Release 2 (words) is implemented.** `langtell` cleaned its Ukrainian frequent list (105 of 377
  entries were Russian words or fragments) and reads 982 Russian words beside the endings, behind the
  same option ([rejifald/langtell#47](https://github.com/rejifald/langtell/pull/47), released in 0.9.0). No form of the
  Ukrainian dictionary reads as one of them, also when it is typed without its apostrophe.
- **How the words were chosen:** by theme, guided by about 8,400 Russian product titles collected for
  it from Ukrainian shops that are not in the title set below. No word was added or removed because of
  that set.
- **The word list is a glossary (owner, 2026-12-30).** It states only whether a word belongs to
  Russian alone, and knows nothing of brands or context. A word Ukrainian has too stays out, even with another
  meaning or only as an old form («корзина», «огорода»). So does known surzhyk («упаковка», «коврик»,
  «заказ»); see [Out of scope](#out-of-scope). A word that is Russian only goes in, also when brands use
  it («здоровье», «линия»). The rule took out 123 words and added six.
- **The ship gate for release 2, against 1.11.0** on the same titles: no Ukrainian title is newly
  hidden, and hidden Russian titles go from 150 to 169 (156 after release 1). «Набор для разборки
  мотоциклетной цепи 13ед.» is hidden, and so is the question release 1 had shown again. On another
  8,236 titles from Ukrainian shop pages, the 21 hidden ones are all Russian titles left on those pages.

## Context

Reported on 2026-12-30 against 1.11.0: Russian product tiles were visible in Google's
sponsored carousel («Рекламовані товари»).

The reported title, «Съемник цепи трансмиссии 420/428/520…», is **not** an instance of this
problem. The classifier reads it as `ru` at rung 1 because of its `ъ`, and a default user with
content hiding on does not see it. The reporter's settings are not known, so this ADR does not claim
to fix that report. Investigating it turned up a different gap on the same results page:
«Набор для разборки мотоциклетной цепи 13ед.» stays visible for every default user.

### What happens today

Read in `langtell@0.7.0` and `extension-v1.11.0`, with the candidate set a default user gets
(`{uk, en, ru}`) and `isolateScripts` on:

1. Rung 1 abstains, because the title has none of `ы э ъ ё`.
2. Rungs 2a and 2b abstain. `words.frequent` is generated from film subtitles, so it holds
   «спасибо» and «доктор» but no shopping vocabulary.
3. Rung 3 (franc) leans `ru` by 0.078. The hide bar is 0.22 (`FRANC_MIN_HIDE_MARGIN` in
   `apps/extension/src/lib/content-conceal.ts`), so the card is kept.

Titles under 24 characters (`RUNG3_MIN_LENGTH`) never reach franc, so «Сумка женская кожаная»
ends as `unknown`.

### Measurements

**A 40-title sample.** 20 Russian and 20 Ukrainian shopping titles, written for this
investigation. They show a direction, not a rate; [decision 6](#6-ship-gate-real-titles-no-ukrainian-title-newly-hidden)
exists because of that.

- 16 of the 20 Russian titles have no marker letter. Movar shows 10 of those 16.
- 5 of those 10 carry a typical Russian adjective ending («кожан**ая**», «мужск**ие**»,
  «мотоциклетн**ой**»). None of the 20 Ukrainian titles does.
- franc on its own hides six titles. Five are Russian. The sixth, «Лампа настольна для школяра»,
  is **Ukrainian**, hidden at 0.226 against the 0.22 bar.

| Title hidden by franc alone            | Lead  | Russian endings |
| -------------------------------------- | ----- | --------------: |
| «Палатка туристическая трехместная»    | 0.525 |               2 |
| «Рюкзак городской для ноутбука»        | 0.350 |               1 |
| «Масло моторное синтетическое»         | 0.348 |               2 |
| «Лампа настольная светодиодная»        | 0.267 |               2 |
| «Зарядное устройство для аккумулятора» | 0.267 |               1 |
| «Лампа настольна для школяра» (uk)     | 0.226 |               0 |

**Endings against real Ukrainian words.** From the 8,726 distinct Cyrillic words in this repository
at `2b39b5de`, words of four letters or more with no marker letter, no Ukrainian-only letter and no
apostrophe were checked with the macOS Ukrainian spellchecker:

| Ending          |        Valid Ukrainian | Not valid Ukrainian | Outcome                      |
| --------------- | ---------------------: | ------------------: | ---------------------------- |
| `-ая`           |                      0 |                  26 | candidate                    |
| `-ие`           |                      0 |                  23 | candidate                    |
| `-ое`           |                      0 |                  13 | candidate                    |
| `-ой`           |            1 («герой») |                  32 | candidate, with exceptions   |
| `-ция`, `-ость` |                      0 |              2 each | candidates, too few examples |
| `-яя`           |                      0 |                   0 | no examples, unproven        |
| `-ого`          | 82 («цього», «нового») |                  11 | **rejected**                 |
| `-ка`, `-ки`    |              80 and 72 |           20 and 12 | **rejected**                 |

`-ого` looks Russian and would have hidden Ukrainian titles. That is why entries are admitted by a
gate and not by eye. The zeros are only what this repository's words show: the same spellchecker
accepts «зграя» and «шахрая», so `-ая` will need exceptions too.

## Decisions

### 1. Two new evidence layers, read together in rung 2c

- **Endings:** word endings that Russian uses and Ukrainian does not.
- **Words:** Russian words, chosen for the titles Movar meets (shopping first), that are not
  Ukrainian words.

Each layer has its own hand-picked data and its own exception list. Both feed one new rung, **2c**:

- A token gives **at most one piece**, even when it matches both layers. A repeated word counts once.
- Endings are read only on words of four letters or more, the range measured above.
- Pieces are candidate-relative, like every other signal (decision 3 of the per-snippet ADR): an
  ending or word counts for a language only if no other candidate shares it. `-ая` therefore proves
  nothing once Belarusian is a candidate. This needs each Cyrillic profile to state which of the
  admitted endings it uses, not only Russian's.
- A language's lead is its own pieces minus the evidence for the strongest other candidate. Own pieces
  come only from the two new layers. Evidence for another candidate is its pieces plus the words in
  its existing lists (`words.function`, `words.frequent`), so Ukrainian words count against Russian.
- A word that two candidates share, in a layer or in an existing list, counts for neither.
- Rung 2c answers only with a lead of **two or more**. Below that it abstains, and the ladder goes on
  to 2b and 3.
- The contradiction veto applies to rung 2c as to every other rung. Under `isolateScripts`, 2c also
  runs on a minority-script span, in the same place between 2a and 2b.

Rung 2c sits **between 2a and 2b**. The ladder stops at the first rung with a lead of one, so placed
after 2b it would never be read for a title where 2b has one weak word («Обогреватель для дома» is
`ru` at 2b with a lead of 1, and kept).

### 2. The dictionary gate

An entry ships only if a test has checked it against a full Ukrainian dictionary:

- **An ending** may match Ukrainian words only if each one is on the ending's exception list. A word
  on the list gives no piece. An ending is dropped when Ukrainian forms words with it freely, so that
  the list could never be complete, as with `-ого`.
- **A word** that is itself a Ukrainian word is not admitted.
- The gate fails the build on any collision that is not listed.

The dictionary is test-only data. It never enters the extension, and its licence is checked and
recorded where it is added. No source for either layer may be Russian in origin.

### 3. Two pieces to hide

Movar hides on rung 2c only with a lead of two, which is the bar frequent words already have. One
piece is not enough, because a Russian brand inside a Ukrainian title supplies one by itself:
«Крем "Чистая линия"».

### 4. Quoted text does not count

Rung 2c reads the title without its quotations. Without this, «Чистая линия» gives two pieces, an
ending and a word, as soon as the word layer knows «линия», and a Ukrainian product is hidden for its
brand name.

It uses the quotation patterns of `langtell`'s `stripQuoted` (`src/internal/scrub.ts`), but **not that
helper as it is**. `stripQuoted` returns the text untouched when quotations hold more than half of its
letters, which is the case for «Крем "Чистая линия"»: 11 letters of 15. Rung 2c drops the quoted part
whatever its size. The contradiction veto keeps the helper unchanged. The cost: a Russian title that
is quoted whole gives no pieces, so rung 2c and franc cannot hide it.

### 5. franc no longer hides on its own

A rung-3 `ru` verdict hides only when the bar of 0.22 is met **and** rung 2c found a net lead of at
least one Russian piece. In the sample this keeps all five correct hides and stops the wrong one.

With the option on, the classifier's verdict carries one more number: the net lead in pieces that
rung 2c counted for the verdict's language, also when a later rung decided. It is negative when the
evidence points the other way. The hide rule stays in Movar's `content-conceal.ts`; `langtell` states
evidence and does not decide what is hidden.

This rule covers cards judged on text alone. A card whose language the page declares
(`packages/lang-detect/src/declared.ts`) never reaches franc and has no per-rung bar. There a rung 2c
verdict counts as a clear text read, as 2a and 2b do today, and overrides the declaration.

Before this ships, the change is run over the saved fixtures, and every Russian card that becomes
visible is listed in the pull request.

### 6. Ship gate: real titles, no Ukrainian title newly hidden

About 200 Ukrainian and 200 Russian real product and video titles are collected and labelled. A
release ships only if, compared with 1.11.0 on that set:

- **no** Ukrainian title is newly hidden, and
- **more** Russian titles are hidden.

Titles whose language is unclear, or that are spelled the same in both languages, are kept in a
separate group with the owner's label and are not counted. The set is committed and stays as a
permanent test through the real hide gate.

### 7. Where it lives

The layers, rung 2c and the piece count ship in `langtell` as an opt-in option, off by default, the
way `isolateScripts` did. Movar turns the option on once, in `MOVAR_CLASSIFY_OPTIONS`
(`packages/lang-detect/src/classify.ts`), so the worker, Movar Audit, the diagnostics panel and the
Safari host app judge a title the same way.

Two places do not follow by themselves:

- **The declared path** goes through `langtell`'s `compile`, which hands options to the classifier one
  by one (`src/compile.ts`). The new option must be added to its config as well, or it is silently
  ignored there.
- **Lists of rungs in Movar.** `2c` joins the trusted rungs in Movar Audit
  (`UNMARKED_PART_FAIL_RUNGS` in `rules/page-declaration.ts`, `HEAD_REPORT_RUNGS` in
  `text-samples.ts`). Otherwise a title that 2b decides today would drop out of the report once 2c
  decides it. The diagnostics panel needs a label for it, and `minHideMargin` a bar of 2.

## Rollout

**Release 1: endings**

1. The labelled title set, with today's verdicts recorded as the baseline.
2. `langtell`: the endings layer, rung 2c, the piece count and the dictionary gate, behind the option.
3. Movar: the new `langtell` version, the option on, and the franc rule from decision 5.

**Release 2: words**

1. `langtell`: remove the Russian words from the Ukrainian frequent list
   ([rejifald/langtell#37](https://github.com/rejifald/langtell/issues/37)). Until then they can
   cancel real Russian evidence.
2. `langtell`: the word layer, through the same gate.
3. Movar: the new `langtell` version, measured on the same title set.

«Набор для разборки мотоциклетной цепи» has one ending, so it stays visible until release 2.

## Consequences

- **More Russian titles are hidden, with a reason anyone can read.** A verdict names the endings and
  words that caused it.
- **Wrong hides by franc end** for Ukrainian titles with no Russian ending or word.
- **Some Russian titles become visible again:** those only franc recognised. Decision 5 has them
  counted first.
- **Unquoted Russian brands remain a risk.** «Крем Чистая линия» without quotation marks gives
  two pieces since release 2 and is hidden.
- **Some titles cannot be decided.** «Кабель для зарядки телефона» is spelled the same in both
  languages and stays visible.
- **Bulgarian and Belarusian are more exposed for default users.** Neither is a candidate by default,
  Bulgarian uses `-ие`, and Belarusian uses `-ая`. Belarusian is mostly protected by the
  contradiction veto (`і`, `ў`); Bulgarian is not. This widens the tradeoff accepted in
  [#103](https://github.com/rejifald/movar/issues/103), and
  [store-policy-stance.md](./store-policy-stance.md) must stay true to it.
- **Movar Audit changes too,** because it shares the classifier. Its fixtures are part of the check.

## Considered and rejected

- **Lower franc's hide bar.** At 0.08 it would hide two more Ukrainian titles in the sample, on top
  of the one hidden today.
- **Raise franc's hide bar.** 0.30 stops the wrong hide, loses two of five correct ones, and stays a
  guess.
- **Rules for shopping tiles only.** YouTube and ordinary results have the same gap, and detection
  would differ by surface.
- **Endings or words alone.** Endings miss «Чехол для телефона»; words miss every product nobody
  listed.
- **A small trained model.** It could catch the most, but it adds training data, download size and
  a verdict nobody can explain.
- **A list of Russian brands.** It never ends, and it puts Russian brand names into the product.

## Out of scope

- **Surzhyk as a layer of its own.** Surzhyk is Russian vocabulary inside Ukrainian speech, so a
  surzhyk word does not say which of the two languages a title is in, and it is neither a Russian piece
  nor a Ukrainian one. A separate layer could recognise it later. What is known so far:
  - _It occurs in Ukrainian titles._ Of the 8,236 titles from Ukrainian shop pages, 40 have one of the
    words left out, and 35 of those also have a Ukrainian letter («Прищепки 8 шт … світло-зелений»).
  - _What leaving it out costs._ Of 8,434 Russian shop titles, 449 have such a word. 166 of them have no
    letter that decides and stay visible.
  - _The limit any such layer must keep:_ surzhyk alone never hides a card, since that would hide
    Ukrainian speakers. At most it could support a Russian piece that is already there, in a title with
    no Ukrainian evidence, and it would need its own labelled titles to prove that.
- A Russian title with `ъ` read as Bulgarian when the user has added Bulgarian («Съемник цепи…»).
  The cause is thin Bulgarian data:
  [rejifald/langtell#42](https://github.com/rejifald/langtell/issues/42).
- Mixed-language shelves judged as one sample, the first class in
  [#375](https://github.com/rejifald/movar/issues/375). The second class there, titles without
  marker letters, is what this ADR addresses.

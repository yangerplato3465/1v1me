# Запросы к ревьюеру

Ревьюер смотрит картинки и числа как арт-директор и файлы не правит. Он работает в отдельном контексте: получает только то, что в запросе, без истории правок.

**Как вызвать.**
- Субагент той же модели: запусти агента с чистым контекстом и передай ему текст запроса ниже вместе с путями к картинкам. Каждый вызов — новый агент, поэтому в запрос клади всё нужное: концепт, контракт, рендеры.
- Другая модель по MCP (например, Codex): можно держать один тред на проект ради общей планки стиля (id запиши в `CLAUDE.md`), но в каждый запрос всё равно клади всё нужное, как субагенту, и не пересказывай историю правок. Такой ревьюер может и генерировать картинки: проси сохранить файл по пути и проверь его сам.

В каждом запросе называй ассет, пиши коротко, по-английски, с путями к файлам и проси короткий ответ с числами.

## 1. Лист модели из концепта

```
You are the art director for a stylised game asset. Concept: <path>. Produce an orthographic model sheet for a 3D
modeller: front, side, back and 3/4 views at the same scale, neutral pose. If you can generate images, also save the
sheet to <path>. Give proportions of each major mass as fractions of total height, and for each notable form say whether
it is one continuous surface or a separate part, what overlaps what and where edges tuck in. Flag anything in the
concept that is presentation style rather than form.
```

Этот запрос нужен, только когда ракурс один. Если видов несколько, нормируй их сам (`references/reference-analysis.md`).

## 2. Проверка контракта (ворота фазы 0)

```
Review this asset contract against the concept before modelling (no edits). Asset: <name>. Concept: <path>,
measurement grids: <paths>, model sheet (if any): <path>, contract: <path>. In ≤10 lines: (a) any form misread (e.g. a
fold modelled as a separate object), (b) proportions outside the contract's per-dimension tolerances, (c) disagree with
any concept-discrepancy decision?, (d) top risks (collisions, resonance, construction), (e) anything missing from the
response map or the defining motion.
```

## 3. Ревью формы (ворота фаз 2–3)

```
Art review, no edits. Preview (0/45/90/180°): <path>; model sheet at the same angles: <path>; engine check sheet
(8 angles, top, face close-ups): <path>. Contract: <path>. List issues as MUST / SHOULD with concrete numbers
(sizes as fractions of height, angles, offsets), max 10 lines. Call out silhouette, proportion, construction,
intersections, see-through, anything visible inside openings (e.g. a face opening).
```

## 4. Ревью движения (ворота фаз 4–5)

```
Motion review, no edits. Targets from the contract: <table>. Metrics before → after: <table: scenario → whole-piece
sway, tip travel, % at hard limit, max per-frame change, settle time, dangle max/mean, foot slide>. Strips (4×2, time
left→right, top→bottom): <paths with what each shows>. In ≤10 lines: (a) does it read physical and pleasant,
(b) anything broken in the strips, (c) top 3 number changes, if any.
```

## 5. Подпись перед публикацией

```
Final check before showing the user (no edits). Concept: <path>, contract: <path>, numbers before → after: <table>,
strips and renders: <paths>. ≤5 lines: any blocker? one optional tweak?
```

## Как пользоваться ответом

- Ревьюер нужен там, где нужен свежий взгляд: прочтение концепта, форма, движение. На каждую мелкую правку его не зови.
- Пункты MUST (блокеры) исправить до показа. SHOULD (вкус) записать и предложить пользователю как следующий шаг, а не полировать без конца.
- Если ревьюер предлагает новую систему (ещё одна симуляция), а цель в балансе, выбери более дешёвый вариант и объясни выбор.
- Пользователю перескажи коротко, что сказал ревьюер и что из этого сделано.

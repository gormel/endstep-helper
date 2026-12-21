# Better Endstep — контекст проекта

Chrome-расширение (Manifest V3) для https://endstep.cc: улучшения интерфейса и помощник в игре.
Репозиторий: https://github.com/gormel/endstep-helper (public), ветка `main`, локально `C:\Users\Tyulen\Documents\git\endstep-helper`.
Аккаунт сайта и GitHub: `gormel`.

## Правило честной игры
Помощник использует только то, что сервер уже отдаёт игроку. Скрытую информацию (рука соперника, порядок библиотеки) не добываем.
Сервер её и не шлёт: рука соперника приходит как `"Hidden card"`, `faceDown: true`.

## Сайт endstep.cc
- Клиент для Magic: The Gathering (неофициальный фан-проект), правила считает движок **Forge** на сервере.
- Фронт: React + React Router, сборка Vite/rolldown, бандлы в `/assets/*-<hash>.js` (имена хэшируются, меняются при деплое).
  Код слегка минифицирован, читается. Полезные чанки: `useWebSocket-*.js` (протокол), `api-*.js`.
- Глобалы страницы: `Howler`, `gsap`, `__REACT_DEVTOOLS_GLOBAL_HOOK__`; стора в `window` нет.
- Сообщения (личка): `GET /api/messages/conversations`, `GET|POST /api/messages/with/<userId>` (`{body, replyToId?}`), `POST …/read`; `GET /api/friends/presence`.
  Запросы — `fetch` с cookie (`credentials: include`), при 401 сайт делает `POST /api/auth/refresh` и повторяет. Приглашение в комнату — `/join/<CODE>` (маршрут `/join/:code`).
- REST: `/api/auth/me`, `/api/decks`, `/api/folders`, `/api/lobbies`, `/api/queue`, `/api/friends`, `/api/tournaments/*`, `/api/ranked-draft`.
- localStorage: префиксы `endstep:*` и `wr-*` (настройки доски, phase stops, auto-yield, размеры).
- Маршруты: `/` (лобби), `/lobby/<uuid>`, `/game/<matchId>`.
- Режимы: Constructed, Commander, Sealed, Draft, vs Bot (Forge AI), Momir, Freeplay, Forgetful Fish.

## Протокол WebSocket `/ws` (JSON, protocolVersion 1)
Конверт: `{type, matchId?, seq?, protocolVersion, timestamp, source:"engine", payload}`.

Служебные: `HELLO`/`HELLO_SNAPSHOT`, `PING`/`PONG`, `VIEW`, `LISTS_INTEREST`/`LISTS_CHANGED`, `LOBBY_UPDATE`, `MOVE`,
`REAUTH`/`REAUTH_OK`, `SPECTATORS`, `SEAT_PRESENCE`, `SERVER_SHUTDOWN`, `CLIENT_RELOAD`.
Подключение к игре: out `GAME_ATTACH` → in `GAME_ATTACH_TICKET` → out `GAME_ATTACH_STATE` → in `ATTACHED` → in `GAME_STATE`.
При переподключении (проверено 10.12.2026) снимок приходит внутри `in ATTACH {matchId, fromSeq, headSeq, frames: [GAME_STATE {…, viewerSeat}]}`; `state.js` разворачивает `frames`.
Перед этим `in MOVE {to, cell, host, origin, ticket}`.

Входящие игровые:
- `GAME_STATE` — полный снимок. `payload`: `phase`, `step` (MAIN1, BEGIN_COMBAT, DECLARE_ATTACKERS, END_STEP…),
  `turnNumber` (строка), `activePlayerId`, `priorityPlayerId`, `players[]`, `stack[]`, `pendingAction`,
  `stormCount`, `matchScore`, `cheatsEnabled`, `isDay/isNight`, `sequenceNumber`, `priorityPromptVersion`.
- `GAME_DELTA` — `payload: {baseSeq, stateHash, hashV, patch: {state: {...частичное}}, pendingAction}`. Мержим глубоко.
- `GAME_EVENT` — `payload.type`: CARD_ZONE_CHANGE, SHUFFLE, COIN_FLIP, GAME_STARTED, HAND_KEPT, ADD_LOG, HAND_SETTLED,
  TURN_BEGAN, TURN_PHASE, LAND_PLAYED, PLAYER_LIFE_CHANGED, ABILITY_ACTIVATED, TRIGGER_FIRED, EFFECT_REPLACED,
  SPELL_RESOLVED, SPELL_REMOVED_FROM_STACK, ATTACKERS_DECLARED, COMBAT_ENDED; есть `message`, `playerName`, `phase`.
- Также `GAME_OVER`, `GAME_GONE`, `ACTION_ERROR`, `ACTION_REFUSED`, `RESYNC`/`REFRESHED`.

Вне игры: `in DM_MESSAGE {message: {id, from: {id, username}, to: {id, username}, body, createdAt}}` — личное сообщение (и входящее, и своё из другой вкладки); hook.js его пересылает.
Тост сайта о нём — `[data-testid="toast"][data-toast-type="info"]` «<ник> sent you a message» в колонке `div.fixed.bottom-20.right-[…].z-[200].flex.flex-col` (колонка остаётся и без тостов).

Игрок (`players[]`): `id` ("0"/"1"), `name`, `life`, `hand[]`, `handSize`, `librarySize`, `battlefield[]`, `graveyard[]`,
`exile[]`, `commandZone`, `manaPool`, `poisonCounters`, `energyCounters`, `commanderDamage`, `commanderTax`, `hasMonarch`…
Своего игрока определяем по руке без `faceDown`.

Карта: `id` (число, совпадает с `data-hand-card-id`), `name`, `zone`, `ownerId`, `controllerId`, `tapped`, `faceDown`,
`isToken`, `power`, `toughness`, `damage`, `types[]`, `subtypes[]`, `counters{}`, `manaCost` ("{1}{U}"), `cmc`, `color`,
`keywords[]`, `oracleText`, `attachedCards[]`, `isAttacking`, `isBlocking`, `hasSummoningSickness`, `isCommander`, `isCompanion`.

`pendingAction` — что сейчас решает игрок: `{type, message, promptVersion, min, max, cardOptions[], stringOptions[], sourceCardName, contextType}`.
Типы: `PRIORITY` (cardOptions = что можно сыграть), `MULLIGAN` (stringOptions "Keep 7"/"Mulligan"), `CHOOSE_TARGETS`, `PAY_MANA`, `CHOOSE_CARDS`.
`YES_NO` — вопрос да/нет: кнопки подписаны `stringOptions[0..1]` или «Yes»/«No», ответ `YES {stringValue}` либо `YES`/`NO`;
рисуются строками `[data-zone="decision-surface"] .wr-ds-actions > .pk-row` (горячие клавиши 1/2; разметка с 13.12.2026 — см. «Обновление сайта 13.12.2026»). Командир в команд-зону (Forge, из исходников):
CR 903.9a — SBA, карта уже на кладбище/в изгнании, текст «<имя>: If a commander is in a graveyard or in exile … may put it into the command zone.»;
CR 903.9b — замещение при уходе в руку/библиотеку («… hand or library … command zone instead»). Подписи меняет `src/zone-prompt.js`.

Исходящие `GAME_ACTION` (`payload.type`, всегда `matchId`, `actionId` (uuid), `promptVersion`):
- `PASS_PRIORITY` (+ `autoPass: "passUntil"`, `autoPassUntil: {mode: "prevEndStep"|"none", startTurn, startPhase}`)
- `PLAY_CARD {cardId, autoPassAfter}`
- `CHOOSE_TARGETS {targets: [cardId]}`
- `AUTO_PAY`, `TAP_MANA {cardId}`, `USE_FLOATING_MANA {stringValue}`, `PAY_LIFE_PHYREXIAN`, `CANCEL` (оплата маны, см. ниже)
- `KEEP_HAND {keepHand}`, `YES {stringValue}` (выбор play/draw)
- `SET_PHASE_STOPS {phaseStopsMyTurn[], phaseStopsOppTurn[], autoPassUntil}`
- `SET_AUTO_YIELDS {autoYieldAbilityKeys[], triggerAccept[], triggerDecline[], autoYieldsDisabled}`

## Оплата маны и автотап (по коду клиента, 12.12.2026)
- Розыгрыш: `PLAY_CARD` → сервер присылает `pendingAction.type = "PAY_MANA"` с полями `cardOptions` (источники, которыми можно платить),
  `floatingMana`, `manaRestrictions`, `phyrexianMana`, `canAutoPay`, `cancelIsDecline`, `irreversiblySpent`, `canUndo`, `contextType` (`mandatory_payment` — нельзя отменить).
- Автотап делает **сервер (Forge)**: кнопка «Auto pay» / клавиша A (хоткей `autoPay`, контекст `payMana`, описание сайта «Let the engine pick a legal payment»)
  шлёт `GAME_ACTION {type: "AUTO_PAY"}` без списка карт. Клиент не выбирает источники и не проверяет, хватает ли маны; блокирует кнопку только при `canAutoPay === false`.
  Обработчики: `onAutoPay` в `GameView-*` (панель решения и клавиша), `MatchMobile-*` (мобильная), компонент оплаты в `handScale-*`.
- Ручная оплата: клик по перманенту на поле во время `PAY_MANA`, если он в `validIds` выбора `context: "mana_payment"` → `TAP_MANA {cardId}`;
  источники из `cardOptions`, которых нет на поле, панель оплаты показывает кнопками (`otherSources`); плавающая мана — `USE_FLOATING_MANA {stringValue: цвет}`.
  Без нужной маны сервер присылает `canAutoPay: false` (кнопка Auto pay неактивна; проверено 13.12.2026). Можно сначала потапать вручную, потом добить `AUTO_PAY` (в истории решений: «Paid with X, then automatically.»). Отмена — `CANCEL` (или `DECLINE` при `CHOOSE_MANA`).
- Клиентских настроек «автоматически платить без вопроса» в коде нет: каждый `PAY_MANA` ждёт действия игрока.
- С 13.12.2026 (новый экран): «Auto pay» и «Cancel» — в панели решения во время оплаты; Auto pay не срабатывает, если подходящей маны нет (кнопка видна, но ничего не происходит).

## DOM-якоря игрового экрана
Классы `wr-*` (wr-game-grid, wr-rail-left/right, wr-phase-bar, wr-hand-card, wr-bf-tile, wr-turn-chip, wr-priority-badge,
wr-ds-* — панель решения), `zone-hand`, `zone-battlefield`, `card-slot`, `card-slot-tapped`.
Атрибуты: `data-hand-card-id`, `data-card-id`, `data-castable`, `data-tapped`, `data-zone`, `data-zone-count`,
`data-player-anchor`, `data-life-anchor`, `data-stack-item-id`, `data-testid`.
Горячие клавиши сайта: Space — pass/confirm, Ctrl+Z — undo, A — auto pay, E/B/R — авто-пас (end of turn / before my turn / action or end step); Enter — старт в лобби.
Обработчики клавиш сайта (в `GameView-*`) висят на `window`, часть в capture, и пропускают события из INPUT/TEXTAREA/contentEditable.

## Устройство расширения
- `src/hook.js` — MAIN world, `document_start`: оборачивает `window.WebSocket` и `send`, шлёт игровые сообщения через
  `window.postMessage({__betterEndstep:true, dir, msg})`.
- `src/state.js` — `window.EndstepState`: снимок + дельты + события; `myId()`, `me()`, `opponents()`, `hasPriority()`, `playable()`.
- `src/recorder.js` — `window.EndstepRecorder`: журнал для багов (см. ниже).
- `src/panel.js` + `panel.css` — кнопка «Helper» в верхнем меню и выпадающая под ней панель (Alt+H), только видимая игроку информация.
  Кнопку `#esh-menu-btn` ставит `attach()` по MutationObserver: в шапке — перед `.es-sup-btn` (`data-mode="head"`); в игре — перед кнопкой меню поля `[data-testid="board-menu-trigger"]`
  (`data-mode="board"`, `position: absolute` в правом верхнем углу моего `zone-battlefield`, левее всплывающей подписи «Menu»; с v0.7.1); запасной вариант старой раскладки — перед кнопкой fullscreen (`data-mode="game"`).
  Панель: `.esh-body` (перерисовывается целиком при каждом изменении state) и `.esh-foot` (заметка `.esh-note` + `.esh-logbar` с кнопками журнала).
- `src/zone-prompt.js` — `window.EndstepZonePrompt`: подписи кнопок вопроса о команд-зоне («Command zone» / зона, где карта останется).
  Меняет текстовый узел подписи внутри `.pk-row` (кнопка `.pk-row-hit` пустая, ответ по клику не меняется); старая разметка (текст в `button`) тоже поддерживается (v0.7.1).
- `src/board-menu.js` — `window.EndstepBoardMenu`: пункт «Main menu» в меню игры `[data-testid="board-menu-popup"]` (портал, рисуется заново при каждом открытии).
  Уходит в лобби `/` без выхода из аккаунта и без сдачи: `history.pushState` + `popstate` (React Router переходит без перезагрузки, проверено 10.12.2026); если экран игры остался, `location.assign('/')`.
  В лобби сайт сам показывает плашку «Your game» с «Back to game» / «Leave game» (последнее спрашивает про concede). На `/game/*` шапки нет, поэтому иначе в лобби не попасть.
- `src/deck-search.js` — `window.EndstepDeckSearch`: строка поиска `.esh-deck-search` в окне выбора при поиске в библиотеке (по имени, типам и `oracleText`, если он есть у карт в `cardOptions`/`contextCards`).
  Скрывает лишние `li` классом `.esh-ds-hidden`; штатное поле сайта (`aria-label="Search cards by name or type"`, есть только при >8 выбираемых) прячется под `html.esh-deck-search-on`. Следит за DOM через MutationObserver (childList).
- `src/attack-pick.js` — `window.EndstepAttackPick`: при объявлении атакующих с несколькими целями (`pendingAction.modeOptions.length > 1`) можно выбрать несколько существ, потом одну цель.
  Первый клик по существу пропускаем (сайт его «взводит»), следующие перехватываем (click в capture, `stopImmediatePropagation`), помечаем `data-esh-atk-pick` и подсказкой `.esh-atk-hint` в панели решения.
  Вид как у штатного выбранного: CSS повторяет наклон `.combat-stage` (`rotate(5deg) translateY(-5px)`) и тень `.frame-attacker` на `.wr-bf-lift > div`, ромбы `.corner-ornaments` копируются от взведённого (`data-esh-orn`).
  Счётчик в панели решения (`span.sr-only` «N selected» + соседний `span` с числом) считает только выбор сайта; модуль меняет `nodeValue` этих текстовых узлов (не заменяет узлы, чтобы обновления React доходили) и следит за `characterData`.
  После клика по цели повторяем для каждого «существо → цель» синтетическими `el.click()` (React их принимает). Повторный клик по взведённому — снять его, взводится следующий из выбранных.
- `src/stack-resolve.js` — `window.EndstepStackResolve`: кнопка «Resolve stack» `.esh-resolve-stack` в заголовке плавающей панели стека, когда в стеке больше двух элементов (v0.7.0).
  Панель стека сайта: `[role="region"][aria-label="The Stack"]`, первый ребёнок — заголовок `[data-stack-titlebar]` (грип, `div.flex-1` с «The Stack», `div` со счётчиком); тянется за pointerdown, поэтому кнопка гасит pointerdown/mousedown.
  Кнопка жмёт штатный «Yield to stack» (горячая клавиша `yieldToStack`, по умолчанию F3; переназначения сайт хранит в `localStorage['endstep:hotkeys:v1']` как `{id: {key, mod?, shift?, alt?}}`).
  Сайт шлёт `PASS_PRIORITY {yieldUntilStackEmpty: true}` (только при моём `PRIORITY` и непустом стеке), сервер пасует, пока стек не опустеет; останавливается, если соперник добавил в стек. Проверено 10.12.2026: 3 Lightning Bolt → одно действие, стек пуст.
  На мобильной раскладке стек — оверлей `aria-label="The stack — N items"`, туда кнопка не ставится.
- `src/friend-invite.js` — `window.EndstepFriendInvite` (задача 13, v0.8.0): кнопка «Invite friend» рядом с «Add a bot» в строке свободных мест комнаты
  (`.es-tbl-seat.es-tbl-open > .es-tbl-acts`, там же «Copy invite link»; видна хосту). Окно `.esh-inv-ov`: друзья из `GET /api/friends`
  (`[{id, username, since, online, activity: {kind}}]`), сортировка онлайн → ник, поиск по нику. «Invite» → `POST /api/messages/with/<userId> {body}`
  с текстом `Join my table "<имя>": <origin>/join/<invite_code>` (код из `GET /api/lobbies/<id>` → `invite_code`, запасной — `.es-tbl-code`; без кода — `/lobby/<id>`).
  Пометка уже приглашённых (v0.12.3): при открытии окна `GET /api/messages/conversations?limit=100` (`{conversations:[{user:{id,username}, lastMessage:{id,body,createdAt,fromMe}, …}], unreadTotal, nextCursor}`),
  затем для друзей с беседой `GET /api/messages/with/<id>?limit=50` (`{messages:[{id, senderId, body, createdAt}], hasMore}`, по возрастанию), по 4 параллельно;
  моё сообщение (`senderId` ≠ друг) со ссылкой на этот стол (`/lobby/<id>` или `/join/<код>`) → бейдж `.esh-inv-badge` «Invited», кнопка «Re-invite».
  В чатах (`.es-chat-log li.es-msg .es-bubble > .es-msg-t`, текст без ссылок) к входящему сообщению (не `li.es-msg-mine`) со ссылкой `endstep.cc/join/…` или `/lobby/<uuid>` — кнопка `.esh-join` «Join» (pushState + popstate; с v0.8.1 только у приглашённого).
  Тост приглашения (v0.8.2): на входящий `DM_MESSAGE` со ссылкой на стол (`from` ≠ я по `/api/auth/me`, путь ≠ текущий) — `[data-esh-invite-toast]` «<ник> invites you to a table» + «Join» + «×», 60 с (пауза при наведении),
  в колонке тостов сайта (родитель родителя `[data-testid="toast"]`) или в своей `.esh-toasts` на том же месте; если колонку сайта убрали, тост переносится в свою.
  Звук (задача 17, v0.9.3): на тот же `DM_MESSAGE` сразу играет звук внимания сайта (`EndstepSound.play()`).
- `src/sound.js` — `window.EndstepSound` (задача 17, v0.9.3). Звуки сайта (`AudioProvider-*.js`): файлы `/audio/<asset>.opus|.m4a`, слоты `{id, bus: ui|game|ambient, candidates}`;
  настройки в `localStorage`: `endstep:audio:v1` `{master: .5, ui: .4, game: .6, ambient: .15, muted, ambientEnabled}` (умолчания), `endstep:audio:assignments:v1` (слот → asset, `__none__` = выкл., `import-…` = свой файл в IndexedDB `endstep-audio`),
  `endstep:audio:gains:v1` (слот → множитель). Громкость сайта = master × шина × gain слота. Звук внимания — слот `ui.toastInfo` (`toast-info`): его сайт играет на своих уведомлениях
  (`notify` в `main-*.js`: «игрок зашёл за стол», «игра началась», «<ник> sent you a message») при показе тоста или мигании заголовка; при нативном уведомлении и выключенных уведомлениях — нет.
  Модуль играет asset слота (свой файл/`__none__` → `toast-info`) через `new Audio`, громкость = master × ui × наша «Invite sound» (`chrome.storage.local` `eshInviteVolume`, 0…2, по умолчанию 1), `muted` сайта — тишина.
  Ползунок «Invite sound» с кнопкой ▶ — в панели Helper (`.esh-sound`, между игровой информацией и журналом).
- `src/auto-confirm.js` — `window.EndstepAutoConfirm` (задача 16, v0.9.0): тоггл «Auto · Confirm & pay» под чипом Hold (`[data-testid="hold-priority-chip"]`, обёртка `div.@container.mt-2`; наш блок `[data-esh-autoconfirm]` сразу после неё, классы чипа: лампа, `label-up`).
  Включён (`chrome.storage.local` `eshAutoConfirm`, класс `html.esh-autoconfirm-on`):
  цели (`CHOOSE_TARGETS`) и выбор при поиске в библиотеке (`CHOOSE_TARGETS`/`CHOOSE_CARDS` с картами из библиотеки) уходят, как только выбрано `min(max, cardOptions.length)` — модуль жмёт штатный Confirm (`button.pk-primary` в окне `[role="dialog"][data-prompt-surface]` или в панели решения);
  если число фиксировано (`min >= need`), Confirm скрыт (`html.esh-ac-hide-confirm`), при «одна или две цели»/«up to» остаётся (и Skip). Одну цель на доске (max 1) сайт отправляет сам — модуль её не трогает.
  Выбрано: `[data-card-id][aria-pressed="true"]` в окне или «N picked» в тексте панели решения. Оплата: на `PAY_MANA` один раз за `promptVersion` жмёт «Auto pay» (`button[aria-label^="Auto pay"]` → `AUTO_PAY`);
  панель оплаты скрыта CSS (`:has(Auto pay)`), пока нет `html.esh-ac-show-pay` — он ставится при `canAutoPay === false` (маны не хватает), `cancelIsDecline` (необязательный платёж «you may pay») и через 1,5 с, если подсказка не ушла.
  Энергия (v0.9.1): «pay any amount of {E}» (Galvanic Discharge) — Forge спрашивает `CHOOSE_NUMBER` «amount of energy to pay» (`minValue`/`maxValue`, ответ `CHOOSE_NUMBER {numberValue}`),
  потом переспрашивает `YES_NO` «Do you want to spend N Energy counter?» (тот же `sourceCardName`, `promptVersion` +1). Модуль отвечает Yes (клик по строке `.pk-row` «Yes» → `YES`), если перед этим я выбрал то же N для той же карты;
  вопрос скрыт (`html.esh-ac-yes`, до 1,5 с). Необязательное «you may pay {E}» без выбора числа остаётся вопросом. Исходящие сообщения модуль слушает сам (`postMessage` хука, `dir: 'out'`).
  Жизни (v0.9.2, проверено 13.12.2026): фетч (`PLAY_CARD` перманента на поле) → `YES_NO` «Pay 1 life?» (`canUndo: true`, `promptVersion` +1, тот же `sourceCardName`). Шокленд — тот же вопрос «Pay 2 life?» и с той же формой
  (и из руки сразу после `PLAY_CARD`, и после фетча — тогда без `canUndo`), различить можно только по тексту карты: у опции в `PRIORITY.cardOptions` поле `abilities[]`
  («{T}, Pay 1 life, Sacrifice …: …» против «As Hallowed Fountain enters, you may pay 2 life. If you don't, it enters tapped.»). Модуль отвечает Yes, если «pay N life» стоит в стоимости
  (текст до «:», без напоминаний в скобках; при `abilityIndex` — `playableAbilities[].cost`) или в «As an additional cost to cast this spell, … pay N life»; шокленд остаётся вопросом.
- `src/content.js` — связка, подсветка `.esh-playable` на картах руки, горячие клавиши Alt+H/L/M/T.
- `src/background.js` — service worker: отправка журнала на Worker (`LOG_URL`, заголовок `X-ESH-Key` = `LOG_KEY`; >49 МБ — gzip). С v0.8.3 токена в расширении нет.
- `worker/` — Cloudflare Worker `esh-log` (бесплатный план): `POST /?caption=…`, multipart с полем `document`; тело не разбирает, а потоком (`FixedLengthStream`) шлёт в `sendDocument?chat_id=…&caption=…`, отвечает JSON-ом Telegram.
  Секреты `TG_TOKEN`, `TG_CHAT_ID`, `ESH_KEY` — только в Cloudflare (`npx wrangler secret put`), деплой `npx wrangler deploy` из `worker/`.
- `tools/tg-secret.js` — старый генератор зашифрованного `src/tg-secret.js` (до v0.8.3); пригоден, чтобы узнать chat id через `getUpdates`.
- `tools/log-timeline.js` — печать сохранённого журнала хронологией (читает и `.json.gz`, печатает `comment`).

## Как исследовать и тестировать
- Играть в `vs Bot` (Forge AI): лобби → выбор колоды (есть «scepter chunt», Modern) → Begin.
- В Claude-in-Chrome вывод JS-инструмента режет «сырые» дампы (фильтр cookie/base64): извлекать регулярками и формой объектов, а не печатать файлы целиком.
- Быстрая проверка без установки: вставить код state.js в страницу и прогнать по логу, собранному хуком `WebSocket.prototype.send`.
- Проверка синтаксиса: `node -e "new Function(fs.readFileSync(f,'utf8'))"` по файлам `src/`.
- Панель можно проверять без браузера: jsdom (`npm i jsdom` во временной папке), `window.eval(panel.js)` и заглушки S/R.

## Обновление сайта 13.12.2026 (новый экран матча)
Анонс сайта: «New match screen and ranked drafts», переделан игровой UI (раскладка областей, подсказки, анимации), вкладка Limited с рейтинговыми драфтами.
Бандлы переименованы (`main-*`, `GameView-*`, `boardCardClick-*`, `react-*`…), `game-src/` устарел (снимок 10.12.2026).
- Раскладка: `.wr-game-root[data-testid="game-root"]` > `.wr-layout-root` из «листов» `.wr-leaf[data-leaf]`: `logArea`, `decision`, `autopass`, `plate:viewer`, `board`, `hand`, `phase`, `controls`
  (`data-leaf-variant`, области можно переставлять — меню поля → Layout). Плашка игрока — `.wr-plate` (`data-plate-seat`), доски — `[data-board-seat]`, `[data-board-cell]`.
- Правой рейки `aside.wr-rail-right` и кнопки «Enter fullscreen» на экране больше нет: fullscreen — пункт меню поля (`[data-testid="board-menu-popup"]`:
  Show decklist, Auto-yields, Settings, Keyboard shortcuts, Enter fullscreen, Layout, Report a problem, Record a macro, Concede, + наш «Main menu»).
- Кнопка меню поля `[data-testid="board-menu-trigger"]` — `absolute top-1 right-1` в моём `.zone-battlefield`, рядом `absolute top-1 right-8` подпись «Menu» (видна при наведении на поле).
- В мультиплеере над досками строка видов (Triptych / Stacked / Focus / Equal), `[data-testid="turn-order"]` и «Reset» (`div.ml-auto`) — в 1×1 её может не быть.
- Панель решения: `[data-zone="decision-surface"]` (`.pk-frame`, `data-state`: `priority`, `question`…, `data-prompt-surface`; у вопроса `role="dialog"`).
  Заголовок `.pk-eyebrow`/`.pk-title`/`.pk-question`, источник — кнопка `aria-label="Preview <карта>"`.
  Основная кнопка `.pk-primary` (пас: `.pk-pass`, подпись `.pk-primary-label` «Pass Priority», клавиша `[data-testid="kcap"]`), вторичные `.pk-secondary` (Undo: `[data-testid="undo-priority"]`), низ `.pk-footer`.
  Варианты выбора (YES_NO и др.) — строки `.wr-ds-actions > .pk-row[data-kind="single"][data-emphasis="primary"|"default"]`:
  внутри пустая кнопка-оверлей `button.pk-row-hit` (`aria-labelledby="<id>-label"`, `aria-keyshortcuts="1"`), подпись в `.pk-row-inner .pk-row-label > span#<id>-label`, клавиша — `kcap` рядом.
  Кнопок с текстом «Yes»/«No» больше нет — поиск подписи только по `button` ломается (так сломалась задача 1).
  Сайт озвучивает ответ строкой `[data-testid="decision-spoken"]` («Yes.» — по `stringOptions`).
  Плавающая мана: пас подтверждается кнопкой «Pass and lose mana».
- Выбор целей (проверено 13.12.2026): на доске — панель решения `data-state="board"` («On the board», текст «N picked, 1 to 2», Confirm `.pk-primary`, Cancel), цель-игрок — клик по плашке (`aria-label="Target <имя>"`, id игроков отрицательные: -1, -2).
  При `max: 1` сайт отправляет `CHOOSE_TARGETS {targets}` сразу по клику; при `max > 1` ждёт Confirm и по достижении max. Arc Trail — два отдельных `CHOOSE_TARGETS` (max 1), Electrolyze — один (min 1, max 2) + `CHOOSE_NUMBER` на распределение.
  Поиск в библиотеке — окно `[role="dialog"][data-prompt-surface]` (`.wr-dialog-content`), всегда с Confirm (при min 0 до выбора подпись `Skip`); Demonic Tutor: `CHOOSE_TARGETS` min 1 max 1, Rampant Growth: min 0 max 1.
- Стек: `[role="region"][aria-label="The Stack"]` (`data-stack-panel`, `data-zone="stack-display"`, `data-stack-mode="floating"`), заголовок `[data-stack-titlebar]` —
  грип `.wr-zone-grip`, `div.flex-1` со слотом `[data-panel-node="title"]`, `div` со слотом `[data-panel-node="actions"]`; тело `[data-stack-body]`, элементы
  `[data-stack-item-id][data-stack-item-kind]` (`aria-label="Stack item N: <имя>"`) в `[data-stack-track] > [data-stack-slot]`. Мобильный оверлей — `aria-label="The stack — N items"`.
  `stack-resolve.js` без изменений работает (проверено 13.12.2026).
- Поле: `.wr-bf-tile`, `.wr-bf-lift`, `card-slot(-tapped)`, `wr-pt-plate`, `wr-commander-crown` (`[data-testid="commander-crown"]`), стопки `[data-stack][data-stack-slot]`.
  Выбор атакующих не изменился (`title="Attack target"`, `aria-label="Attack <имя>"`, `.frame-attacker`, `combat-stage`), `attack-pick.js` работает (проверено 13.12.2026); `data-player-anchor` больше нет.
- Команд-зона игрока: кнопка `aria-label="View command zone — <имя>, commander tax +N"` открывает окно «<имя>'s Command Zone», клик по карте — розыгрыш.
- В Claude-in-Chrome JS-вывод с фрагментами кода сайта часто режется фильтром («Cookie/query string data»): извлекать списки классов/атрибутов/строк регулярками.

## Верхнее меню (проверено 10.12.2026; на экране игры устарело — см. выше)
- Вне игры: `header.es-head` → `a.es-brand`, `nav.es-nav` (ссылки `.es-nav-a`), справа `.es-me`: счётчик онлайна, кнопка Social `.es-so-btn`, `Support` `.es-sup-btn`, аватар `.es-av-btn`.
- На `/game/*` шапки нет. Верх экрана — строка `aside.wr-rail-right > div.flex.justify-end` с кнопкой `aria-label="Enter fullscreen"` (в полноэкранном режиме `Exit fullscreen`).
- Кнопка «Menu» игры (`[data-testid="board-menu-trigger"]`) стоит посреди поля, на краю зоны `zone-battlefield`, а не вверху.
- Маршрут меняется без перезагрузки (React Router), поэтому вставленные элементы надо переставлять по MutationObserver.

## Панель решения и приоритет (проверено 10.12.2026; разметку панели см. «Обновление сайта 13.12.2026»)
- Панель решения: `[data-zone="decision-surface"]` (`.wr-ds-active`, при срочности `data-urgent="true"`), кнопки в `.wr-ds-actions`.
  Кнопка паса: текст `PASS PRIORITY` (во время отправки `PASSING…`); в `textContent` к нему приклеена подпись клавиши: `Pass PrioritySpace`. Пока решает соперник: текст `WAITING <имя> is deciding.`, кнопок нет.
- Счётчик хода: `.wr-turn-chip`, текст `YOUR TURN`/`OPP TURN` + `T<n>` + имя.
- Карты руки: `[data-hand-card-id]`, имя в `img[alt]`; `data-castable` не учитывает ману.
- Пока резолвится заклинание и выбирает игрок, сервер ставит `priorityPlayerId` = тот, кто выбирает; второму приходит `pendingAction: null`.
  Проверено: Mind Rot (выбирает цель) и инстант неактивного игрока в чужой ход (выбирает кастер). В обоих случаях сайт показывает WAITING, кнопки паса нет.
- Объявление атакующих (`DECLARE_ATTACKERS`, проверено 10.12.2026): `cardOptions` = кто может атаковать, `modeOptions` = цели
  (`{index, description: "<имя> (Player)"}` или `{index, description: "<имя> (Planeswalker)", cardId}`). Если целей больше одной, сайт работает по одному:
  клик по существу «взводит» его (`armed`, редьюсер `No` в чанке handScale), клик по цели назначает; клик по другому существу перевзводит. Alpha Strike — `armed: {kind:'all'}`.
  Пока взведено: у карты-цели `title="Attack target"` (класс `frame-defender`), у плашки соперника `div[data-player-anchor][aria-label="Attack <имя>"]`. Выбранные атакующие (взведённые и назначенные) — внутренний `.frame-attacker` у `.wr-bf-tile`.
  Отправка: `DECLARE_ATTACKERS {attackers: [id], blockers: {id: index цели}}` (так, `blockers`, сайт называет защищающихся).
  Одинаковые перманенты вне выбора лежат стопкой (`[data-stack][role=group]` > `[data-stack-slot][data-card-id]`), в режиме выбора атакующих разложены отдельными `.wr-bf-tile`.
- Проверка без перезагрузки расширения: код модуля вставить в страницу (MAIN world), `S` — заглушка, `pendingAction` брать из `postMessage` хука (`__betterEndstep`, `dir: 'in'`).
  Несколько целей атаки в vs Bot: Cheats → spawn «Liliana of the Veil» + «Donate» (отдать планешвокера боту) + существа с ускорением («Raging Goblin»), мана — Add mana. Баттлы (двусторонние карты) spawn не создаёт.
- Окно выбора карт (`CHOOSE_CARDS`/`CHOOSE_TARGETS` вне доски, например поиск в библиотеке): список `li[data-eligible="true"] > button[data-card-id]`
  (выбираемые = `pendingAction.cardOptions`, идут первыми) и `li[data-eligible="false"]` (= `pendingAction.contextCards`, серые). Зона карт: `"library"` и т. п.
  Невыбираемые `li` без `data-card-id`, имя только в `aria-label`. Штатный поиск сайта: только по имени и типу, только при >8 выбираемых.
  Если поиск берёт не любую карту, `content.js` ставит `html.esh-lib-search`, CSS обводит выбираемые зелёным (`S.partialLibrarySearch()`, v0.4.2/0.4.4); у выбранной (`aria-pressed="true"`) зелёной рамки нет, остаётся штатная жёлтая (v0.4.5).
  Сайт игнорирует клик по невыбранной карте, когда выбрано `max`; `deck-search.js` (click в capture на document) сначала кликает самую раннюю выбранную (`aria-pressed="true"`), снимая её, и выбор меняется (v0.4.4).
- `PRIORITY.cardOptions` (проверено 10.12.2026) — по таймингу, без учёта маны: инстант из руки есть и при 0 земель; нетапнутые земли на поле тоже там (`zone: "Battlefield"`, `abilities: ["({T}: Add {W}.)"]`, `manaCost: "no cost"`).
  Поле `playableAbilities` (`{index, cost, description}`) есть не всегда: Forge кладёт туда только способности, которые сейчас можно активировать. Если у нецелевой способности нет законных целей (например, все атакующие с hexproof после Heroic Intervention), остаётся одна мана-способность, `playableAbilities: null`, и клик по земле шлёт `PLAY_CARD` без `abilityIndex`: земля просто тапается за ману (MANA_LOG, без сообщения об ошибке; журнал 15.12.2026, Mystifying Maze). Это список способов сыграть/активировать от сервера (Forge), включая альтернативные стоимости (Force of Will: обычная и «exile a blue card»): при `length >= 2` клик по карте открывает меню выбора (`GameView-*.js`), выбор уходит как `PLAY_CARD {cardId, abilityIndex}`; при 0–1 — `abilityIndex: undefined`. Полезные поля опции: `zone` («Hand», «Battlefield»), `manaCost`, `cmc`, `abilities[]` (текст правил).
  Хватает ли маны, сервер не сообщает; честный учёт (цвета, удешевления, альтернативные стоимости, запреты вроде Voice of Victory) — это клиентский движок правил, поэтому автопас «нет доступных действий» отменён (v0.6.1).
  Запреты на розыгрыш сервер учитывает сам: при Voice of Victory у соперника в его ход инстанты из руки в `cardOptions` не попадают.
- Проверка без перезагрузки расширения на `/game/*`: CSP запрещает `eval`, поэтому код модуля вставлять прямо текстом JS-инструмента; state получить, закрыв сокет (перехват `WebSocket.prototype.send` → `close()`), сайт переподключится и пришлёт `ATTACH`.
- Клиент сам шлёт `GAME_ATTACH` → `REFRESH` → `REFRESHED` (обновление тикета), состояние при этом не приходит.

## Тестирование вдвоём
- vs Bot не годится для проверки выборов соперника: Forge AI решает мгновенно.
- Practice-стол (vs bot) поддерживает Cheats: spawn в руку, draw, add mana.
- Вход «Play as a guest» даёт временный аккаунт. Стол из «Open a table» по умолчанию Private с инвайт-кодом (вход: «Have an invite code?» на главной).
  Схема: гость во встроенном браузере хостит, аккаунт gormel в Chrome заходит по коду.

## Журнал для багов (src/recorder.js, с версии 0.2.0)
- `hook.js` пересылает все сообщения сокета, кроме PING/PONG/LISTS_*/LOBBY_UPDATE, полностью; ключи с ticket/token/session и т. п. заменяются на `[redacted]`.
- Записи: `in`/`out` (сообщения, копия на момент записи: `state.js` мутирует payload GAME_STATE), `ws` (open/close),
  `dom` (текст и кнопки панели решения, `.wr-turn-chip`), `input` (клавиши и клики на экране игры, не в чате), `anomaly`, `mark`, `note`.
- Аномалия (через 400 мс после изменения, чтобы не ловить кадр задержки): кнопка паса при `pendingAction.type !== 'PRIORITY'`
  или при чужом `priorityPlayerId`; WAITING при моём приоритете. В аномалию и отметку входит снимок state и HTML панели.
- Хранение: `chrome.storage.local` (`eshlogIndex` + куски `eshlog:<matchId>:<n>` по 200 записей), последние 5 партий; Alt+L сохраняет JSON, Alt+M ставит отметку, Alt+T / «Send Log» шлёт журнал в Telegram-бот разработчика (с версии 0.3.0: `recorder.sendTelegram()` → сообщение `esh-tg-send` → `background.js`).
  Поле заметки (`.esh-note`, до 300 символов) в панели под блоком событий (`.esh-foot`, вне перерисовываемого `.esh-body`): попадает в журнал полем `comment` и в подпись Telegram, после успешной отправки очищается (с версии 0.4.1).
- Разбор: `node tools/log-timeline.js файл.json [--all] [--from s] [--to s]`.
- Объём: около 75 КБ на ход, партия — единицы МБ (поэтому `unlimitedStorage`).
- `me()`/`hasPriority()` исправлены: «я» запоминается по первой руке с открытыми картами; приоритет = мой `priorityPlayerId` и `pendingAction.type === 'PRIORITY'`.

## Снимок кода клиента (`game-src/`)
- `game-src/` — снимок фронта endstep.cc (index.html + все JS/CSS-чанки, 10.12.2026), только для чтения кода сайта.
  В git не идёт (`.gitignore`), в расширение не подключается; при упаковке расширения исключать. Карта чанков и способ обновления — `game-src/README.md`.
- Главное: игра — `GameRoute-*`/`GameView-*`; протокол — `useWebSocket-*`; столы/мультиплеер — `TableView-*`; очередь и матчмейкинг — `main-*`.
- Сеть к endstep.cc из терминала закрыта; снимать через встроенный браузер (скачивание файлов из него не работает, передавать кусками base64 через JS-инструмент).

## Идеи / TODO
- Подсказки по ходу на основе `pendingAction` и видимой доски; авто-действия через штатные `GAME_ACTION`.
- История партий / статистика.

## Проверка новой версии (задача 18, v0.10.0)
- `background.js`: сообщение `esh-update-check {force?}` → `{current, latest, page, zip, available}`. Источник — `GET https://api.github.com/repos/gormel/endstep-helper/releases/latest`
  (`tag_name` `v<версия>`, zip — ассет `endstep-helper-<версия>.zip` из workflow Release). Кэш `chrome.storage.local` `eshUpdate` на 6 ч, после ошибки повтор через 30 мин (лимит API без токена — 60 запросов/ч).
- `panel.js`: `checkUpdate()` (из `content.js` при загрузке и раз в час), `showUpdate()` — класс `esh-has-update` у `#esh-menu-btn` (бейдж «new» через `::after`) и блок `.esh-update` над `.esh-body`.
- Бейдж появится, только когда версия релиза больше версии в манифесте: после поднятия версии в `main` до запуска Release индикации нет.

## Подсветка играбельных карт (задача 2, v0.11.0)
- `state.js` `castable()`: `playable()` из руки, отфильтрованные по мане. Источники — свои незатапанные перманенты: земли (цвет по базовым подтипам и по `oracleText` «{T}: Add …», «any color» → WUBRG; земля без текста и подтипов → {C}; земля с текстом без «{T}: Add» — фетч — ничего), прочие с «{T}: Add» (существа без `hasSummoningSickness`), плюс `manaPool` (ключи — буквы или названия цветов: формат ключей не проверен, пул приходил пустым `{}`).
  Цветные символы сопоставляются разным источникам перебором, остальное — generic. Упрощения: X = 0, фирексийская оплачена жизнью, {2/W} как {W}, нет удешевлений, налога командира, convoke, Treasure и т.п. Карты не из руки и без манакоста не фильтруются.
- Базовые земли приходят с пустым `oracleText`, цвет только из `subtypes` («Plains»); Sacred Foundry — `subtypes: ["Mountain","Plains"]`, `oracleText: "({T}: Add {R} or {W}.)"` (12.2026).
- Тоггл «Highlight playable cards» в панели Helper, `chrome.storage.local` `eshHighlightPlayable`, по умолчанию выкл.; при выключенном `content.js` снимает `.esh-playable`. Рамка — снаружи карты (`outline-offset: 2px`): внутреннюю перекрывает картинка.

## Известные карты в руке соперника (задача 19, v0.12.0)
- Скрытая рука соперника в state: `"Hidden card"`, `faceDown: true`, id-заглушки по позиции (`1010000000…`), реальные id не приходят.
- Реальные id и имена есть в событиях (проверено 20.12.2026, vs Bot, Thoughtseize):
  `CARD_REVEALED {toZone: "Hand" (зона, откуда показаны), playerName: владелец, cardId, cardIds[], cardNames[], cardSetCodes?, message "Look at Forge AI's hand: …"}` — `playerIndex` тут не владелец (пришёл "0" у карт бота);
  выбор сброса — `CHOOSE_CARDS` с `cardOptions`/`contextCards` в зоне `"OpponentHand"` (без `ownerId`);
  `CARD_ZONE_CHANGE {cardId, cardName, fromZone, toZone, zoneOwnerIndex}` — уход из руки с реальным id (`Hand -> Graveyard`, `Hand -> Battlefield`), скрытый добор — `"a card: Library -> Hand"` без id и имени, спавн читом — `"a card: (created) -> Hand"`.
  `zoneOwnerIndex` = `players[].id`. Также `DISCARD_LOG {cardId, playerName}`.
- `state.js` (`known`): копит по игроку `[{id, name, turn}]`; полный показ руки (карт ≥ handSize) заменяет список; карта, ушедшая в руку соперника с именем (сервер называет её, только если видно), добавляется;
  уход из руки — удаление по id (без id — по имени); любой `Hand -> Library` этого игрока стирает список; новая игра матча (другой `gameId`) — сброс; `handSize` 0 — сброс.
  Хранится в `sessionStorage` `eshKnownHand:<matchId>` (переживает перезагрузку страницы). API: `knownHand(playerId)`.
- Сайт сам показывает показанные карты (лог, «Reveals N», трекер `reveal-tracker`), но не следит, остались ли они в руке.
- `src/opp-hand.js` — `window.EndstepOppHand`: плашка соперника `[data-leaf="plate:opponent"] .wr-plate` (своя — `plate:viewer`), имя — `.wr-player-nameplate[aria-label]`,
  счётчики `.wr-tally-cell` (руки — `span` с `[data-zone-icon="hand"]` и `.sr-only` «cards in hand»; кладбище и изгнание — кнопки). Клик (capture) по счётчику руки соперника открывает попап `.esh-oh-pop`
  с картинками сайта `/api/cards/image?name=<имя>&_v=2` (CSP `img-src 'self' … scryfall`), бейдж — атрибут `data-esh-known` + `::after`, пометка счётчика — `data-esh-oh` (класс React затирает). Закрытие — ×, Esc, клик мимо.
  Попап перестраивается только при изменении содержимого (иначе × подменяется между mousedown и mouseup и клик теряется), мутации внутри него наблюдатель пропускает (v0.12.1).
  Неизвестные карты (handSize − известные) — рубашкой вверх `.esh-oh-back`, как закрытые карты сайта: картинки рубашки у сайта нет, он рисует блок `bg-face-down-surface border-face-down-edge` (`--color-face-down-surface: #2a1f14`, `--color-face-down-edge: #4a3d28`) со знаком «?» (v0.12.2).

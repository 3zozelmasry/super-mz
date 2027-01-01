# Super Mz

<!-- github only -->
![Super Mz: Claude watches motion and hears sound](docs/images/banner.png)

[![Tests](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
<!-- /github only -->

**بتوفّر توكنز وبتخلي Claude أسرع** في المونتاج وفي التحكم في الكمبيوتر. بيشوف الشاشة والفيديو كحركة وبيسمع الصوت، فبينفّذ ويكمّل، من غير ما يقف بعد كل خطوة ياخد سكرين شوت. في القياس: **62% توكنز أقل** في شغل الشاشة، و**83% أقل** في مشاهدة الفيديو.

**Saves tokens and makes Claude faster** at video editing and at working on your computer. It sees the screen and videos as motion and hears sound, so it acts and carries on instead of stopping for a screenshot after every step. Measured: **62% fewer tokens** for work on the screen, **83% fewer** for watching video.

**[طريقة تثبيت البلوجن على Claude](#طريقة-تثبيت-البلوجن-على-claude)** · [بالعربي](#بالعربي)

**[How to install it in Claude](#how-to-install-it-in-claude)** · [English](#english)

---

<!-- github only --><div dir="rtl"><a id="install"></a><!-- /github only -->

## طريقة تثبيت البلوجن على Claude

<!-- github only -->
![خطوات التثبيت: افتح Customize ثم Plugins، اضغط Add marketplace والزق الرابط، اضغط Install، اقفل التطبيق وافتحه](docs/images/install-ar.png)
<!-- /github only -->

**محتاج مرة واحدة بس:** ويندوز 10 أو 11، و[تطبيق Claude للكمبيوتر](https://claude.com/download)، و[Node.js](https://nodejs.org) (نزّله وثبّته زي أي برنامج).

1. افتح تطبيق Claude على الكمبيوتر، ومن القايمة الجانبية اختار **Customize** ثم **Plugins**.
2. اضغط **Add marketplace** والزق الرابط ده:
   ```
   https://github.com/3zozelmasry/super-mz
   ```
3. هتلاقي **Super Mz** ظهرت. افتحها واضغط **Install**.
4. اقفل تطبيق Claude وافتحه تاني.
5. ابدأ شات جديد وجرّب: «شوف شاشتي بـ Super Mz».

من هنا بتشتغل لوحدها مع كل محادثة. أول مرة ممكن Claude يستأذنك ينزّل برنامج ffmpeg (39 ميجا، مرة واحدة بس).

- **التحديثات:** شغّل **Sync automatically** في نفس الصفحة، وأي نسخة جديدة هتوصلك لوحدها.
- **تثبيت من ملف:** [نزّل super-mz.plugin](https://github.com/3zozelmasry/super-mz/releases/latest/download/super-mz.plugin)، وفي صفحة **Plugins** اختار رفع ملف واختاره.
- **تشيلها:** افتحها من **Plugins** واضغط **Remove**.

<!-- github only --></div><!-- /github only -->

## How to install it in Claude

<!-- github only -->
![The steps: open Customize and Plugins, choose Add marketplace and paste the link, press Install, restart the app](docs/images/install-en.png)
<!-- /github only -->

**You need, once:** Windows 10 or 11, the [Claude desktop app](https://claude.com/download) and [Node.js](https://nodejs.org).

1. In the Claude desktop app open **Customize** in the sidebar, then **Plugins**.
2. Choose **Add marketplace** and paste:
   ```
   https://github.com/3zozelmasry/super-mz
   ```
3. Open **Super Mz** in the list and press **Install**.
4. Close the Claude app and open it again.
5. Start a new chat and say "watch my screen with Super Mz".

From then on it works by itself in every conversation. The first time, Claude may ask to download ffmpeg (39 MB, once).

- **Updates:** turn on **Sync automatically** on the same page.
- **From a file:** [download super-mz.plugin](https://github.com/3zozelmasry/super-mz/releases/latest/download/super-mz.plugin) and choose the upload option on the **Plugins** page.
- **In Claude Code:** `/plugin marketplace add 3zozelmasry/super-mz`, then `/plugin install super-mz@super-mz`.
- **Remove it:** open it under **Plugins** and press **Remove**.

---

<!-- github only -->
## شكلها إيه · What it looks like

**رسالة ظهرت تلت ثانية واختفت.** المفتاح رجع لوحده، ولو أخدت سكرين شوت بعدها هتشوف الصورة رقم 2 ومش هتعرف ليه. الشريط مسك السبب في الصورة رقم 1.

**A message that was there for a third of a second.** The switch jumped back. A screenshot afterwards shows picture 2 and not the reason. The film caught it in picture 1.

![A film of two moments: a message appears and the switch is on, then the message is gone and the switch is off](docs/images/screen.jpg)

**فيديو كامل في نظرة واحدة:** كل لقطة، وكل قطعة بوقتها، ومستوى الصوت تحتها.

**A whole clip in one look:** every shot, every cut with its time, and the level of the sound below.

![A storyboard of a 12-second clip with time stamps and a sound level line](docs/images/storyboard.jpg)

**الصوت والصورة على نفس الساعة.** [الفيديو ده](docs/demo.mp4) اتعمل من غير صوت، والبلوجن ركّبت عليه 15 مؤثر وراجعتهم بنفسها.

**Picture and sound on one clock.** [This clip](docs/demo.mp4) was made without sound. The plugin put 15 effects on it and checked them itself.

![Film strip, spectrogram and level of the same clip, with every sound marked](docs/images/sound.jpg)

---
<!-- /github only -->

<!-- github only --><div dir="rtl"><!-- /github only -->

## بالعربي

### بتوفّر قد إيه

| | من غيرها | مع Super Mz | التوفير |
|---|---|---|---|
| 20 خطوة على الشاشة | 31,200 توكن | 11,700 توكن | **62%** |
| 24 لقطة من فيديو | 28,700 توكن | 4,900 توكن | **83%** |
| بعد كل خطوة | ينفّذ، يستنى، يصوّر | نداء واحد | خطوتين |

الأرقام متقاسة مش تقدير، والمقارنة مع سكرين شوت واحدة بس لكل خطوة وصورة لكل لقطة. الرد بعد الخطوة بياخد أقل من ثانية في المتوسط، ولو مفيش حاجة اتغيرت بيبقى سطر واحد من غير صورة. طريقة القياس مكتوبة في [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md#what-it-costs).

### بتعمل إيه

**شاشتك كفيلم، مش سكرين شوت ورا سكرين شوت.** البلوجن بتصوّر الشاشة باستمرار في رام الجهاز. بعد أي خطوة Claude بياخد شريط واحد فيه كل اللي حصل من آخر مرة بص فيها: اللحظات المهمة بتوقيتها، مكبّرة على الحتة اللي اتحركت، ومعاها شكل الشاشة دلوقتي. لو رسالة ظهرت نص ثانية واختفت، هتلاقيها في الشريط. ولو عندك خلفية متحركة أو فيديو شغال في ركن، بيتعلم يتجاهلهم ويبلّغ بالجديد بس.

**فيديوهاتك من غير رفع.** بيتفرج على الملف من على جهازك: كل اللقطات، ومكان كل قطعة بالظبط، والسكتات، وإيقاع الموسيقى. وبعد الريندر يراجع النتيجة بنفس الطريقة.

**ودان للمونتاج.** بيسمع الصوت ويعرف إيه اللي بيحصل إمتى: ووش، خبطة، باب، كلام، موسيقى. ويقولك أنهي قطعة مالهاش صوت، وأنهي صوت سابق أو متأخر وبكام.

**بيركّب الصوت مظبوط.** مؤثرات على القطعات، وموسيقى إيقاعها بيقع على اللحظة اللي تختارها وبتوطى لوحدها تحت الكلام. اللحظة المهمة في كل صوت بتنزل على وقتها بالظبط، وبمستوى طبيعي يناسب اللي حواليها. بعدها بيسمع الملف النهائي ويقيس بنفسه كل صوت نزل فين. الفيديو الأصلي مابيتلمسش، والصورة بتتنسخ زي ما هي من غير ما جودتها تقل.

### جرب تقوله

- «افتح اللعبة وجرب المود ده، وقولي لو في تهنيج أو حاجة بتختفي»
- «استنى الريندر يخلص وبعدها كمل»
- «منتج الفيديو `D:\clips\talk.mp4`: شيل السكتات وخلي القطعات على المزيكا»
- «حط مؤثرات صوتية طبيعية على `D:\clips\intro.mp4` وركب تحته الموسيقى دي»
- «الصوت مش راكب على الصورة، شوف الفرق فين وبكام»
- «دوّر في فولدر المؤثرات بتاعي على صوت ووش قصير»

### الخصوصية والأمان

- **بيشوف كل اللي على الشاشة**، حتى البرامج اللي ماديتهاش إذن في Computer use. لو في حاجة خاصة، اقفلها أو قوله يصوّر نافذة واحدة بس.
- التصوير بيبدأ لما Claude يستخدم الأداة، وبيقف لوحده بعد 10 دقايق من غير استخدام، أو لما تقوله «وقف التصوير».
- التسجيل في الرام بس ومابيتحفظش. اللي بيتبعت لـ Claude هو صور الشرايط والنتائج المكتوبة، زي أي سكرين شوت. ملفات الفيديو والصوت نفسها بتفضل على جهازك.
- مابتمسحش ومابتبدلش أي ملف من ملفاتك. النتيجة دايمًا ملف جديد.
- السمع شغال على جهازك من غير نت. الموقع الوحيد اللي بتكلمه هو PyPI، ومرة واحدة عشان تنزّل ffmpeg بعد موافقتك.

### الحدود

- نماذج Claude نفسها بتقبل صور وكلام بس، مش فيديو ولا صوت. البلوجن بتحوّل الحركة والصوت لصورة واحدة مليانة لحظات وقايمة بالتوقيتات، فبيفهم اللي حصل، بس مش بث مباشر.
- بيعرف نوع الصوت، مش بيكتب الكلام اللي بيتقال، وأسماء الأصوات تخمين ذكي بنسبة مكتوبة جنبه.
- تحت كلام عالي ممكن يفوته مؤثر واطي وهو بيسمع. لكن قياس الأصوات اللي ركّبها هو بيفضل دقيق.
- تصوير نافذة واحدة شغال على ويندوز بس.

### لو حصلت مشكلة

| المشكلة | الحل |
|---|---|
| Claude بيقول الأداة مش موجودة | اتأكد إن تطبيق الكمبيوتر مفتوح وإن Node.js متسطب، واقفل التطبيق وافتحه |
| الشاشة طالعة سودا في لعبة | شغّل اللعبة في وضع Borderless أو Windowed |
| عايز تعرف إيه المتسطب | قوله: `اعمل status لـ Super Mz` |

<!-- github only --></div><!-- /github only -->

---

## English

### What it saves

| | Without | With Super Mz | Saved |
|---|---|---|---|
| 20 steps on the screen | 31,200 tokens | 11,700 tokens | **62%** |
| 24 moments of a video | 28,700 tokens | 4,900 tokens | **83%** |
| After every step | act, wait, take a screenshot | one call | two round trips |

These numbers were measured, against only one screenshot per step and one picture per moment. An answer takes less than a second on average, and when nothing changed it is one line without a picture. How it was measured: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md#what-it-costs).

### What it does

**Your screen as a film, not one screenshot after another.** The screen is recorded continuously in memory. After each step Claude gets one film sheet with everything that happened since its last look: the moments that matter, time-stamped and zoomed to what moved, plus the current screen with a coordinate ruler. A popup that lived for a third of a second is on it. A live wallpaper or a video in a corner is not: it learns what always moves and reports only what is new.

**Your video files without uploading them.** A storyboard with every shot, exact cuts, dissolves, flashes, pauses, loudness and the beat grid of music. Claude checks its own renders the same way.

**Ears for editing.** It hears what happens when, to a few milliseconds, with a name for each sound, and tells which cuts have no sound and which sounds are early or late.

**Sound that sits.** Effects land on cuts to the sample, music starts so that a beat falls on the moment you choose and steps back under speech, and levels follow what is around them. Afterwards the plugin listens to the finished file and measures where each sound really landed. The original file is never touched and the picture is copied without re-encoding.

| Tool | What it is for |
|---|---|
| `screen_watch` | the live screen: what happened since the last look |
| `video_watch` | a video or sound file as a storyboard with an edit map |
| `sound_listen` | what is heard when, and how it fits the picture; compares sounds |
| `sound_place` | effects and music on a video, checked by listening |
| `sound_find` | searches a folder of sounds by name and by ear |
| `sound_make` | thirteen effects made in code, as WAV files |
| `mz_setup` | status, the one-time ffmpeg download, stop recording |

Three skills teach Claude when and how to use them: `watch-screen`, `watch-footage` and `sound-on-picture`. A short note at the start of every conversation tells Claude that they are there.

### Requirements

- The Claude desktop app, open on the same computer.
- Windows 10 or 11 (64-bit). Linux with X11 also works. On macOS the automatic tests pass, but recording the screen there has not been tried yet; it needs the Screen Recording permission.
- [Node.js](https://nodejs.org) 18 or newer, installed for the whole system (`winget install OpenJS.NodeJS.LTS`), then restart the Claude app.
- ffmpeg 4.4 or newer. If there is none, Claude asks before a one-time 39 MB download of the official imageio-ffmpeg package from PyPI, checked by SHA-256.

### Privacy and safety

- It sees **everything on the screen**, including apps you have not granted to Computer use. Close private things, or ask for a single window.
- Recording starts when Claude uses the tool and stops after 10 idle minutes or when you say so. It stays in memory and is never saved.
- Only film sheets and written results go to Claude, like any screenshot. Your video and sound files stay on your computer; listening happens there, offline.
- Nothing of yours is deleted or replaced. Results are always new files.
- The only host the plugin contacts is files.pythonhosted.org, once, for ffmpeg, after you agreed. More in [SECURITY.md](SECURITY.md).

### Limits

- Claude models accept images and text, not video or audio. The plugin packs motion and sound into pictures and timed lists; it is not a live stream.
- It names kinds of sounds, with a score, and does not transcribe speech.
- Under loud speech, soft effects can go unnoticed when listening. The report on sounds it placed itself is exact even then.
- Watching a single window works on Windows only.

### Settings

Optional environment variables: `SUPER_MZ_FPS` (capture rate), `SUPER_MZ_BUFFER_MB` (memory for the recording, default 320), `SUPER_MZ_IDLE_MIN` (default 10), `SUPER_MZ_FFMPEG` (path of your own ffmpeg), `SUPER_MZ_HWACCEL=off` (decode video files without the graphics card), `SUPER_MZ_HOME` (data folder).

### Development

No dependencies and no build step. `npm test` makes its own test media with ffmpeg and runs everything. [CONTRIBUTING.md](CONTRIBUTING.md) has the commands and the house rules, [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) the inner workings.

### License and credits

MIT, see [LICENSE](LICENSE). The sound model and other third-party parts are listed in [NOTICE.md](NOTICE.md). The idea of giving Claude ears for sound design comes from [earshot](https://github.com/Leonxlnx/earshot) by Leon Lin; this is an independent implementation.

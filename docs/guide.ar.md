<div dir="rtl">

# إعداد صندوق ذكاء اصطناعي يعمل دون إنترنت

[English](guide.md)

يحوّل هذا الدليل حاسوباً واحداً إلى «صندوق ذكاء اصطناعي» خاص لمكتب صغير أو لعائلة. بعد الإعداد يعمل دون إنترنت: تبقى النماذج وصفحة المحادثة والإعدادات كلها على الجهاز. كل خطوة تذكر ما تفعله ولماذا، وما كان تقديراً أو لم يُجرَّب يُذكر صراحةً.

رُوجعت المعلومات في هذا الدليل على المصادر الرسمية بتاريخ 2026-12-11. الإصدارات تتغير بسرعة، فراجع الروابط قبل الاعتماد على أي رقم.

## 1. ما الذي تحصل عليه، وما الذي لا تحصل عليه

تحصل على:

- مشغّل نماذج محلي ([Ollama](https://docs.ollama.com/faq)، برخصة MIT) مع نموذج أو نموذجين يتعاملان مع العربية.
- صفحة محادثة في المتصفح: [Open WebUI](https://docs.openwebui.com/) لمكتب فيه عدة حسابات، أو صفحة المحادثة المدمجة في [llama-server من llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) (برخصة MIT) لحاسوب واحد.
- إعدادات تُطفئ النماذج السحابية وفحص التحديثات وإرسال بيانات الاستخدام.
- سجلاً بقيمة SHA-256 لكل ملف نموذج، لتثبت لاحقاً أن شيئاً لم يتغير.
- الأمر `offline-ai-box check` الذي يبيّن أي منفذ TCP يستمع خارج العنوان الذي اخترته (وUDP أيضاً مع `--udp`). وهو يقرأ المنافذ، لا قواعد جدار الحماية.

لا تحصل على:

- مرشِّح للمحتوى. ملف العائلة `templates/Modelfile.family` مجموعة تعليمات للنموذج، ويمكن لمستخدم مُصرّ أن يقنع النموذج بتجاوزها.
- إجابات بجودة النماذج السحابية الكبيرة. النماذج المحلية الصغيرة تخطئ، خاصة في الحقائق والأرقام واللهجات، فتحقّق من الإجابات المهمة.
- استشارة قانونية في الرخص. ملاحظات الرخص أدناه ملخّص مع روابط.

## 2. تقدير العتاد

الذاكرة هي التي تحدد النموذج الذي يعمل. يحتاج النموذج تقريباً إلى حجم ملفه، ومساحة للمحادثة (ذاكرة KV)، وقليلاً لبرنامج التشغيل ([Hugging Face: GGUF](https://huggingface.co/docs/hub/gguf)، [Ollama: طول السياق](https://docs.ollama.com/context-length)). تحسب الأداة ذاكرة KV لكل نموذج من عدد طبقاته ورؤوس المفاتيح والقيم فيه، كما ينشرها الناشر في ملف `config.json` للنموذج: 2 × الطبقات × رؤوس المفاتيح والقيم × حجم الرأس × 2 بايت × عدد الرموز، وهي ذاكرة f16 التي يستعملها Ollama افتراضياً. وفوق ذلك تحجز 4 غيغابايت لنظام التشغيل و1.5 غيغابايت لـ Open WebUI، وتضيف 0.5 غيغابايت لكل نموذج لبرنامج التشغيل، وتترك 10% فارغة. هذه الحجوزات تقديراتنا.

طول المحادثة مهم. الطول الافتراضي في Ollama هو 4096 رمزاً على جهاز ذاكرة رسومياته أقل من 24 غيبيبايت ([Ollama: طول السياق](https://docs.ollama.com/context-length)). للمستندات الأطول اضبط `OLLAMA_CONTEXT_LENGTH=8192` للخادم كله، أو `PARAMETER num_ctx 8192` في ملف Modelfile، وخطّط بالأمر `offline-ai-box size --context 8192`.

شغّل `offline-ai-box size` على الجهاز نفسه لتحصل على أرقامه. الجدول التالي لحاسوب دون بطاقة رسوميات، لاستعمال المكتب، ومحادثة بالطول الافتراضي في Ollama (4096 رمزاً)، ومحادثة واحدة في الوقت نفسه:

| الذاكرة | المتبقي للنماذج (مع Open WebUI) | الاختيار مع Open WebUI | الاختيار مع صفحة المحادثة المدمجة |
|---|---|---|---|
| 8 غيغابايت | 2.5 غيغابايت | `none` — لا يتسع أي نموذج من القائمة بجانب Open WebUI | `phi4-mini` |
| 16 غيغابايت | 10.5 غيغابايت | `ministral-3:8b` | `ministral-3:14b` |
| 32 غيغابايت | 26.5 غيغابايت | `ministral-3:14b` | `ministral-3:14b` |
| 64 غيغابايت | 58.5 غيغابايت | `ministral-3:14b` | `ministral-3:14b` |

ملاحظات:

- هذه تقديرات. بعد تحميل النموذج يعرض الأمر `ollama ps` الاستهلاك الفعلي.
- على جهاز 8 غيغابايت مع Open WebUI يحتاج حتى `qwen3:1.7b` نحو 2.6 غيغابايت مع هامش 10%، وهذا أكثر من 2.5 غيغابايت المتبقية. استعمل صفحة المحادثة المدمجة، أو محادثة أقصر (`--context 2048`).
- بطاقة رسوميات بذاكرة كافية تجعل الإجابات أسرع بعدة مرات. الأمر `offline-ai-box size --vram 8` يأخذها في الحساب ويفضّل نموذجاً يتسع في البطاقة.
- عدة أشخاص يتحادثون في الوقت نفسه يضاعفون ذاكرة المحادثة ([أسئلة Ollama الشائعة](https://docs.ollama.com/faq)). استعمل `--parallel 3` لتخطط لثلاثة معاً.
- القرص: اترك ثلاثة أضعاف حجم النماذج فارغاً على الأقل، للنماذج ونسخة على ذاكرة USB والتحديثات.
- لا يحصل جهاز 64 غيغابايت على اختيار أكبر لأن القائمة تتوقف عند 14 مليار معامل؛ فالنماذج الأكبر بطيئة على المعالج. مع بطاقة رسوميات كبيرة، ابحث بنفسك عن نماذج أكبر.

## 3. اختيار النماذج ورخصها

يطبع الأمر `offline-ai-box models` هذه القائمة. عمود «العربية» يبيّن أين يذكر الناشر العربية: في بطاقة النموذج، أو في مقال للناشر فقط، أو لا يذكرها.

| وسم Ollama | حجم التنزيل | الرخصة | الاستعمال في مكتب | العربية |
|---|---|---|---|---|
| `qwen3:1.7b` | 1.4 غيغابايت | Apache-2.0 | نعم | مقال الناشر |
| `phi4-mini` | 2.5 غيغابايت | MIT | نعم | في البطاقة |
| `qwen3:4b` | 2.5 غيغابايت | Apache-2.0 | نعم | مقال الناشر |
| `ministral-3:3b` | 3.0 غيغابايت | Apache-2.0 | نعم | في البطاقة |
| `qwen3:8b` | 5.2 غيغابايت | Apache-2.0 | نعم | مقال الناشر |
| `ministral-3:8b` | 6.0 غيغابايت | Apache-2.0 | نعم | في البطاقة |
| `gemma3:12b` | 8.2 غيغابايت | شروط Gemma | نعم، مع قيود استخدام يجب تمريرها لمن تقدّم لهم الخدمة | غير مذكورة |
| `qwen3:14b` | 9.3 غيغابايت | Apache-2.0 | نعم | مقال الناشر |
| `ministral-3:14b` | 9.1 غيغابايت | Apache-2.0 | نعم | في البطاقة |
| `llama3.2:3b` | 2.0 غيغابايت | Llama 3.2 | بشروط: عبارة «Built with Llama» وحدّ 700 مليون مستخدم | غير مدعومة رسمياً |
| `command-r7b-arabic` | 5.1 غيغابايت | CC-BY-NC-4.0 | **لا: للاستعمال غير التجاري فقط** | في البطاقة |
| `aya-expanse:8b` | 5.1 غيغابايت | CC-BY-NC-4.0 | **لا: للاستعمال غير التجاري فقط** | في البطاقة |

المصادر: [بطاقة Qwen3 8B](https://huggingface.co/Qwen/Qwen3-8B)، [مقال Qwen3](https://qwenlm.github.io/blog/qwen3/)، [بطاقة Phi-4-mini](https://huggingface.co/microsoft/Phi-4-mini-instruct)، [بطاقة Ministral 3 8B](https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512)، [بطاقة Gemma 3](https://huggingface.co/google/gemma-3-12b-it)، [شروط Gemma](https://ai.google.dev/gemma/terms)، [بطاقة Llama 3.2](https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct)، [بطاقة Command R7B Arabic](https://huggingface.co/CohereLabs/c4ai-command-r7b-arabic-02-2025)، [رخصة Cohere غير التجارية](https://cohere.com/cohere-labs-cc-by-nc-license)، [بطاقة Aya Expanse](https://huggingface.co/CohereLabs/aya-expanse-8b)، وصفحات الوسوم في [ollama.com/library](https://ollama.com/library).

نماذج عربية أولاً ليس لها وسم رسمي في Ollama (تُستورد كما في القسم 9):

- [Fanar-1-9B-Instruct](https://huggingface.co/QCRI/Fanar-1-9B-Instruct) من QCRI، برخصة Apache-2.0، وسياق 4096 رمزاً. وهو مبني على Gemma 2 9B، فتنطبق عليه [شروط Gemma](https://ai.google.dev/gemma/terms) أيضاً، ومنها تمرير قيود الاستخدام.
- [Jais-2-8B-Chat](https://huggingface.co/inceptionai/Jais-2-8B-Chat) من Inception، برخصة Apache-2.0، وسياق 8192 رمزاً. يطلب التنزيل بيانات التواصل معك.
- [ALLaM-7B-Instruct-preview](https://huggingface.co/humain-ai/ALLaM-7B-Instruct-preview) من سدايا. وسم البطاقة Apache-2.0، لكن ملف LICENSE لم يُفتح بتاريخ 2026-12-11، فاعتبر الرخصة غير معروفة حتى تقرأها.

لتقرير كامل عن رخصة مجلد نموذج، استعمل [model-license-checker](https://github.com/malik7mb7/model-license-checker).

## 4. الإعداد ما دام الإنترنت متاحاً

1. ثبّت Ollama من [ollama.com/download](https://ollama.com/download). يستمع Ollama افتراضياً على 127.0.0.1 والمنفذ 11434، وواجهته البرمجية بلا كلمة مرور ([Ollama: المصادقة](https://docs.ollama.com/api/authentication)).
2. نزّل النماذج التي اخترتها، مثل `ollama pull ministral-3:8b`.
3. إن استعملت Open WebUI مع Docker فثبّت Docker Engine بالإصدار 28.0.0 أو أحدث: قبل 28.0.0 كان بوسع أجهزة أخرى في الشبكة نفسها الوصول إلى منافذ منشورة على 127.0.0.1 ([ملاحظات إصدار Docker 28](https://docs.docker.com/engine/release-notes/28/)). نزّل الصور الآن، والملف `templates/compose.yaml` يثبّتها بالإصدار وبالبصمة (digest): `docker compose -f templates/compose.yaml --profile webui pull`. صورة Open WebUI تتضمن نموذجي التضمين والكلام الافتراضيين، ومع ذلك قد يفشل أول رفع لمستند في تثبيت جديد دون إنترنت إن لم يكن نموذج التضمين محفوظاً ([Open WebUI: الوضع دون اتصال](https://docs.openwebui.com/tutorials/maintenance/offline-mode/)). ارفع مستنداً تجريبياً واحداً ما دمت متصلاً.
4. إن استعملت llama-server فنزّل ملف GGUF بنفسك. لا تستعمل `-hf` على الصندوق، لأنه ينزّل من الإنترنت.
5. سجّل قيم التجزئة (القسم 7).

## 5. إطفاء السحابة والتحديثات وبيانات الاستخدام

يطبع الأمر `offline-ai-box config` هذه الإعدادات، والملف `templates/offline-ai-box.env` فيه الأسطر نفسها.

| الإعداد | القيمة | السبب | المصدر |
|---|---|---|---|
| `OLLAMA_HOST` | `127.0.0.1:11434` | الواجهة البرمجية بلا كلمة مرور، فأبقِها على هذا الجهاز | [أسئلة Ollama](https://docs.ollama.com/faq) |
| `OLLAMA_NO_CLOUD` | `1` | يُطفئ النماذج السحابية والبحث في الويب (أو `"disable_ollama_cloud": true` في `~/.ollama/server.json`) | [أسئلة Ollama](https://docs.ollama.com/faq) |
| `OLLAMA_ORIGINS` | ليس `*` | القيمة `*` تسمح لأي صفحة ويب في المتصفح باستدعاء الواجهة | [أسئلة Ollama](https://docs.ollama.com/faq) |
| `LLAMA_ARG_HOST` | `127.0.0.1` | القيمة الافتراضية لـ llama-server، فأبقِها | [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) |
| `LLAMA_ARG_OFFLINE` | `1` | يستعمل الملفات المحفوظة فقط، بلا شبكة | [llama-server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) |
| `WEBUI_AUTH` | `true` (القيمة الافتراضية) | إن أُطفئ تسجيل الدخول صار كل من يصل إلى الصفحة مديراً | [متغيرات Open WebUI](https://docs.openwebui.com/reference/env-configuration/) |
| `ENABLE_OPENAI_API` | `false` | مفعّل افتراضياً، ولا اتصال بـ OpenAI في صندوق دون إنترنت | [متغيرات Open WebUI](https://docs.openwebui.com/reference/env-configuration/) |
| `OFFLINE_MODE` | `true` | لا فحص للتحديثات ولا تنزيل للنماذج | [متغيرات Open WebUI](https://docs.openwebui.com/reference/env-configuration/) |
| `HF_HUB_OFFLINE` | `1` | لا اتصال بـ Hugging Face | [Open WebUI دون اتصال](https://docs.openwebui.com/tutorials/maintenance/offline-mode/) |
| `ENABLE_VERSION_UPDATE_CHECK` | `false` | لا فحص للإصدار | [متغيرات Open WebUI](https://docs.openwebui.com/reference/env-configuration/) |
| `RAG_EMBEDDING_MODEL_AUTO_UPDATE` و`RAG_RERANKING_MODEL_AUTO_UPDATE` و`WHISPER_MODEL_AUTO_UPDATE` | `false` | لا فحص لتحديث النماذج عند التشغيل | [Open WebUI دون اتصال](https://docs.openwebui.com/tutorials/maintenance/offline-mode/) |
| `ENABLE_COMMUNITY_SHARING` | `false` | مفعّل افتراضياً (تسمّيه الوثائق المشاركة مع المجتمع)، ولا حاجة إليه في صندوق دون إنترنت | [تحصين Open WebUI](https://docs.openwebui.com/getting-started/advanced-topics/hardening/) |
| `ANONYMIZED_TELEMETRY` و`DO_NOT_TRACK` و`SCARF_NO_ANALYTICS` | `false` و`true` و`true` | مضبوطة في الصورة الرسمية، فأبقِها خارج Docker أيضاً | [ملف Dockerfile لـ Open WebUI](https://github.com/open-webui/open-webui/blob/main/Dockerfile) |
| `ENABLE_SIGNUP` | `false` | اضبطه بعد إنشاء حساب المدير (القسم 6). القيمة `true` الصريحة يُفشلها الفحص | [متغيرات Open WebUI](https://docs.openwebui.com/reference/env-configuration/) |

كل برنامج يقرأ القيمتين «صح» و«خطأ» بطريقته. يقبل Open WebUI القيمتين `true` و`false` فقط، وتُعدّ `1` و`yes` و`on` عنده «خطأ». ويقبل llama.cpp القيم `1` و`true` و`on` و`enabled`، و`0` و`false` و`off` و`disabled`. ويقبل Ollama القيم `1` و`t` و`true`، و`0` و`f` و`false`. ويبلّغ `check` عن أي قيمة لا يفهمها البرنامج.

أين تضعها:

- **ويندوز:** يقرأ Ollama متغيرات البيئة الخاصة بالمستخدم. أغلق Ollama من شريط المهام، واضبط المتغيرات من «تحرير متغيرات البيئة لحسابك»، ثم شغّل Ollama من جديد ([أسئلة Ollama](https://docs.ollama.com/faq)).
- **لينكس (systemd):** نفّذ `sudo systemctl edit ollama.service` وأضف `Environment="OLLAMA_NO_CLOUD=1"` تحت `[Service]`، ثم `sudo systemctl daemon-reload` و`sudo systemctl restart ollama` ([أسئلة Ollama](https://docs.ollama.com/faq)).
- **Docker:** قسم `environment:` في `templates/compose.yaml` يتضمنها.
- **Open WebUI:** يحفظ الإعدادات في قاعدة بياناته، وتتقدّم على هذه المتغيرات بعد أول تشغيل. راجع المفاتيح نفسها في إعدادات المدير.

ينزّل Ollama على ماك وويندوز تحديثاته بنفسه عند الاتصال، ويتوقف ذلك حين يكون الصندوق دون إنترنت. لم نجد مفتاحاً موثّقاً لإيقافه.

## 6. اختر من يصل إلى الصندوق

- **عائلة على حاسوب واحد:** كل شيء على 127.0.0.1، فلا يصل إليه أحد آخر في الشبكة.
- **مكتب:** صفحة المحادثة فقط على عنوان الصندوق في الشبكة، ويبقى Ollama على 127.0.0.1. لا تستعمل `0.0.0.0` أبداً: معناه كل بطاقات الشبكة، ومنها شبكة Wi-Fi لم تخطر لك. والمنافذ التي ينشرها Docker تتجاوز جدران الحماية مثل ufw ([Docker: تصفية الحزم](https://docs.docker.com/engine/network/packet-filtering-firewalls/)).

افتح صفحة المحادثة للمكتب بهذا الترتيب، كي لا يُنشئ أحد غيرك الحساب الأول (فهو يصير المدير):

1. ابدأ دون ضبط `BIND_IP` (أي على 127.0.0.1): `docker compose -f templates/compose.yaml --profile webui up -d`.
2. افتح `http://127.0.0.1:3000` على الصندوق نفسه وأنشئ حساب المدير.
3. اضبط `ENABLE_SIGNUP=false` وأعد التشغيل: `ENABLE_SIGNUP=false docker compose -f templates/compose.yaml --profile webui up -d`. والمدير يضيف الحسابات الأخرى.
4. الآن فقط اضبط عنوان الشبكة: `BIND_IP=192.168.1.20 ENABLE_SIGNUP=false docker compose -f templates/compose.yaml --profile webui up -d`. ضع القيمتين في ملف `.env` بجانب `compose.yaml` كي تبقيا بعد إعادة التشغيل.

ولا كلمة مرور في llama-server وLM Studio أيضاً ما لم تضبطها: شغّل llama-server بالخيار `--api-key` (أو `LLAMA_API_KEY`)، وفعّل «Require Authentication» في إعدادات خادم LM Studio، قبل وضعهما على عنوان في الشبكة. ويحذّر `check` حين يكونان متاحين من الشبكة.

رخصة Open WebUI: من الإصدار 0.6.6 لا يجوز إزالة علامتها التجارية إلا إن كان المستخدمون 50 أو أقل خلال أي 30 يوماً، أو كانت لديك رخصة مؤسسية ([رخصة Open WebUI](https://docs.openwebui.com/license)). المكتب الصغير يقع عادةً ضمن هذا الحد. LibreChat (برخصة MIT) وAnythingLLM (برخصة MIT، ويُطفأ إرسال بيانات الاستخدام فيه بـ `DISABLE_TELEMETRY=true`) بديلان لا يغطيهما هذا الدليل.

## 7. سجّل قيم تجزئة النماذج وتحقق منها

```bash
offline-ai-box hash ~/.ollama/models --out ~/.ollama/models.sha256
offline-ai-box verify ~/.ollama/models.sha256
```

القائمة بصيغة `sha256sum` والمسارات فيها نسبية إلى ملف القائمة، فتعمل أيضاً مع `sha256sum -c` على لينكس، وتنتقل مع نسخة النماذج على ذاكرة USB. ضع القائمة في مجلد النماذج أو في المجلد الذي فوقه. يسمّي Ollama ملفات الطبقات `sha256-<القيمة>`، ويتحقق الأمر `hash` من أن كل اسم يطابق المحتوى. الملفات التي تشبه أسماؤها المفاتيح أو كلمات المرور تُتخطّى ولا تُقرأ أبداً، أما ملفات المقسِّم مثل `special_tokens_map.json` فتُحسب بصمتها. والرابط إلى مجلد تذكره أنت يُتبَع، أما الروابط داخله فتُتخطّى. وغياب أي ملف خطأ، لا قائمة فارغة.

يقرأ `verify` الملفات التي داخل مجلد القائمة فقط. ويرفض المسارات المطلقة، و`..`، والروابط أو نقاط الربط (junctions) في الطريق، والأسماء التي تشبه المفاتيح، كي لا تجعله قائمة من شخص آخر يقرأ ملفات أخرى.

شغّل `hash` بالمستخدم الذي يملك النماذج، لا بـ `sudo`. إن كانت الملفات لمستخدم آخر (مثل `ollama` على لينكس) فامنح مستخدمك صلاحية القراءة بدلاً من ذلك.

## 8. افحص الصندوق

```bash
offline-ai-box check --interface 192.168.1.20
docker compose -f templates/compose.yaml exec -T open-webui env | offline-ai-box check --settings-file - --container --tools open-webui --no-listeners
systemctl show ollama -p Environment | offline-ai-box check --settings-file - --tools ollama --no-listeners
```

افحص الإعدادات التي تعمل بها البرامج فعلاً، لا ملف قالب: مرّر مخرجات `env` من داخل الحاوية، أو `systemctl show` لخدمة على لينكس. الخيار `--container` يقبل `0.0.0.0` داخل الحاوية، لأن المنفذ المنشور وحده يحدد هناك من يصل إليها، وفحص المنافذ يغطي ذلك. ولا يُحتفظ من المدخلات إلا بالأسماء الواردة في القسم 5، وكل ما سواها، ومنه الأسرار، يُحذف فوراً.

يقرأ الأمر `check` المنافذ المفتوحة للاستماع بأداة النظام نفسه، وبمسارها الكامل دائماً، لا من المجلد الحالي ولا من `PATH`: `%SystemRoot%\System32\netstat.exe -ano` على ويندوز، و`/usr/sbin/ss -ltnp` (أو `/usr/bin/ss`) على لينكس، و`/usr/sbin/netstat -an -p tcp` على ماك، وهو يُظهر منافذ كل المستخدمين، ويضيف `lsof` أسماء البرامج حيث يستطيع. يفحص TCP، وأضف `--udp` لفحص UDP أيضاً. ويقرأ كذلك الإعدادات ونماذج Ollama المثبتة. ويفشل عند:

- أي برنامج يستمع على كل بطاقات الشبكة أو على عنوان لم تختره؛
- نموذج «سحابي» في Ollama (اسمه ينتهي بـ `cloud`)؛
- إعداد من القسم 5 ناقص أو خاطئ؛
- Docker Engine أقدم من 28.0.0.

المنفذ الذي ينشره Docker يظهر منفذاً لبرنامج `docker-proxy`. يسأل `check` برنامج Docker (`docker ps`، بمساره الكامل، وبحدّ 10 ثوانٍ) عن الحاوية والصورة التي يتبع لها المنفذ. وصورة ذكاء اصطناعي معروفة (Ollama وllama.cpp وvLLM وLocalAI وغيرها) على الشبكة تنال التحذير نفسه من غياب كلمة المرور. وإن تعذّر سؤال Docker (غير مثبت، أو بلا صلاحية) فمنفذ `docker-proxy` تحذير يُراجَع باليد، ولا يكون أبداً «سليم» بصمت. والمنافذ 11434 و9931 و8080 و3000 و8000 و1234 تُعدّ منافذ ذكاء اصطناعي أياً كان البرنامج.

ويحذّر حين يكون Ollama أو llama-server أو LM Studio أو خادم على المنفذ 8000 متاحاً على الشبكة دون كلمة مرور، وحين يكون هناك وكيل (proxy) مضبوط، وحين يعمل Docker دون أن يظهر منفذ لـ `docker-proxy`. الخيار `--only-ai` يُخفي فقط منافذ البرامج المعروفة التي ليست أدوات ذكاء اصطناعي، والحاويات ذات الصورة المعروفة التي ليست كذلك؛ أما منافذ الحاويات التي لم يتعرّف عليها والبرامج التي لا يعرف اسمها فتبقى، لأن صفحة المحادثة قد تكون على أي منفذ.

ما لا يراه: الفحص يقرأ المنافذ، لا قواعد جدار الحماية. قد ينشر Docker منفذاً بقواعد جدار الحماية وحدها (`"userland-proxy": false`)، وعندها لا يظهر له منفذ مستمع. فراجع أيضاً عمود PORTS في `docker ps`. على لينكس شغّل الفحص بـ `sudo` ليتمكن `ss` من تسمية برامج المستخدمين الآخرين.

المخرجات التي لا يفهمها لا تُعدّ أبداً «لا شيء يستمع»: رمز الخروج عندها 3، والأسطر التي لم يفهمها تُعدّ ويُبلَّغ عنها. رموز الخروج: 0 كل شيء سليم، 1 توجد مشكلات، 2 خطأ في الاستعمال، 3 تعذّر الفحص. وإذا انطبق 1 و3 معاً فالرمز 1.

## 9. استيراد نموذج عربي بصيغة GGUF

ما دمت متصلاً، نزّل ملف GGUF من صفحة النموذج على Hugging Face. ثم دون اتصال:

```text
FROM ./fanar-1-9b-instruct.Q4_K_M.gguf
```

احفظ هذا السطر في ملف باسم `Modelfile` بجانب ملف النموذج، ونفّذ `ollama create fanar -f Modelfile` ([Ollama: الاستيراد](https://docs.ollama.com/import)، [Modelfile](https://docs.ollama.com/modelfile)). بعض النماذج تحتاج أيضاً سطر قالب للمحادثة، فراجع بطاقة النموذج.

## 10. ملف العائلة

الأمر `ollama create family -f templates/Modelfile.family` يبني نموذجاً بقواعد قصيرة بالعربية والإنجليزية: لغة بسيطة، ومساعدة في الواجبات بالشرح، ولا محتوى عنيفاً أو للكبار، ولا طلب لبيانات شخصية. وهو ليس مرشِّحاً. ضع الحاسوب في غرفة مشتركة، وتحدّث مع الأطفال عمّا يمكن أن يخطئ فيه النموذج.

## 11. النماذج على ذاكرة USB

اضبط `OLLAMA_MODELS` على مجلد في الذاكرة (على لينكس يحتاج المستخدم `ollama` صلاحية القراءة والكتابة)، وانسخ مجلد النماذج إليه، واحفظ `models.sha256` بجانبه. شغّل `offline-ai-box verify` بعد كل نسخ.

## 12. ما لم يُتحقَّق منه

- أرقام الجدول تقديرات، وليست قياسات على أجهزة حقيقية. أعداد الطبقات والرؤوس للنماذج `gemma3:12b` و`llama3.2:3b` و`command-r7b-arabic` و`aya-expanse:8b` مأخوذة من الأرقام المنشورة عادةً، لأن ملف `config.json` لها يحتاج تسجيل دخول.
- لم تُنزَّل صور Docker على الجهاز الذي كُتب عليه هذا الدليل. مهمة التكامل المستمر على GitHub تشغّل `docker compose config` على `templates/compose.yaml` (مع 127.0.0.1، ومع `BIND_IP` في الشبكة المحلية، ومع `[::]` في IPv6)، وتشغّل حاوية Ollama الحقيقية على 127.0.0.1 دون نموذج، وتفحص بيئة الحاوية نفسها ومنافذها بالأمر `offline-ai-box check`، ثم تنشر حاوية ثانية على عنوان جهاز التشغيل في الشبكة المحلية وتتأكد أن الفحص يعطي تحذيراً بغياب كلمة المرور حين يكون هذا العنوان مختاراً، ويفشل حين لا يكون مختاراً، ثم تنشر حاوية ثالثة على 0.0.0.0 وتتأكد أن الفحص يفشل، وتحسب بصمات مجلد تجريبي دون `sudo`. ولا تشغّل Open WebUI.
- على ماك يقرأ التكامل المستمر منفذاً حقيقياً على 127.0.0.1 بالأداة `netstat`، أما المنفذ المفتوح على كل الواجهات فجُرّب فقط بعيّنتين مخترعتين من `netstat` و`lsof`.
- سلوك Open WebUI في الحساب الأول وفي `ENABLE_SIGNUP` مأخوذ من وثائقه، ولم يُشغَّل.
- لم يُنزَّل أي نموذج ولم يُشغَّل من أجل هذا الدليل.

</div>

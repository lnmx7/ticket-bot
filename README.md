# Ticket Bot — Discord Support Tickets

> A Discord support-ticket bot: open-ticket button with a reason form, a private channel per ticket, claim and confirm-to-close, and chat transcripts saved to a log channel and sent to the ticket owner.

[🌐 Live page / صفحة المشروع](https://ahmadds.qzz.io/w/ticket-bot) · [⬇️ Download / تحميل](https://ahmadds.qzz.io/files/ticket_bot.zip)

**Version:** 1.0.0  
**Language:** JavaScript  
`Discord` `Bot` `JavaScript` `Node.js` `Tickets` `Support` `discord.js` `Dark Studio`

## 🚀 Setup
1. Download the project and extract it, then install Node.js (v18 or newer) on your PC, or make sure it's on your hosting
2. From the Discord Developer Portal, create a bot, copy its token and enable Message Content Intent (needed for transcripts)
3. Open `config.json` and replace `ضع توكن البوت هنا` ("put the bot token here") with your bot token
4. Open a terminal in the project folder (type `cmd` in the folder's address bar and press Enter), then install the packages with the {{Install packages command}}
5. Start it with the {{Run command}}
6. Invite the bot with Manage Channels, Send Messages, Embed Links, Attach Files and Read Message History
7. In your server run `/setup` and choose the support role, the category and the logs channel
8. Members open tickets with the button, and support staff can use `/add`, `/remove`, `/rename` and `/close`

```bash
# Install packages command
npm install
# Run command
node index.js
```

## 🚀 طريقة التشغيل
1. نزّل المشروع وفك الضغط عنه، وثبّت Node.js (الإصدار 18 أو أحدث) على جهازك أو تأكد إنه مثبت على الاستضافة
2. من Discord Developer Portal أنشئ بوت وانسخ التوكن وفعّل Message Content Intent (للسجل)
3. افتح `config.json` وضع التوكن مكان "ضع توكن البوت هنا"
4. افتح الـ cmd داخل مجلد المشروع (اكتب cmd في شريط عنوان المجلد واضغط Enter)، ثم نزّل الحزم عن طريق {{أمر تثبيت الحزم}}
5. شغّل المشروع عن طريق {{أمر التشغيل}}
6. ادعُ البوت بصلاحيات Manage Channels و Send Messages و Embed Links و Attach Files و Read Message History
7. في السيرفر نفذ /setup واختر رتبة الدعم والكاتيجوري وروم السجلات
8. الأعضاء يفتحون التذاكر من الزر، والدعم يستخدم /add و /remove و /rename و /close

## 📝 بالعربي

**بوت تذاكر**

بوت تذاكر دعم فني لديسكورد: زر لفتح التذكرة مع سبب، روم خاص لكل تذكرة، استلام وإغلاق بتأكيد، وحفظ سجل المحادثة في روم اللوق وبالخاص.

---
Made with ❤️ — more projects at https://ahmadds.qzz.io

📦 [All versions / كل الإصدارات](https://github.com/lnmx7/ticket-bot/releases)

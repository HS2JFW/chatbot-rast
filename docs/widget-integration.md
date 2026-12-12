# BU AI Assistant - Web Chat Widget Integration Guide

คู่มือการติดตั้งและการใช้งาน **BU AI Assistant Floating Web Chat Widget** สำหรับผู้ดูแลเว็บไซต์ของคณะ สำนัก และหน่วยงานต่างๆ ภายในมหาวิทยาลัยกรุงเทพ

---

## 1. วิธีติดตั้งบนหน้าเว็บ (Quick Installation)

เพียงคัดลอกโค้ดสคริปต์ด้านล่างนี้ วางไว้ก่อนปิดแท็ก `</body>` ในหน้า HTML ของเว็บไซต์คุณ:

```html
<!-- Bangkok University AI Assistant Floating Chat Widget -->
<script src="https://jdev.bu.ac.th/widget.js" 
        data-title="BU Assistant" 
        data-theme="#003366" 
        data-position="bottom-right" 
        defer></script>
```

---

## 2. ตัวเลือกการปรับแต่ง (Configuration Attributes)

สามารถปรับแต่งผ่าน HTML `data-*` attributes ในแท็ก `<script>`:

| Attribute | ค่าเริ่มต้น (Default) | ตัวอย่างค่า | คำอธิบาย |
| :--- | :--- | :--- | :--- |
| `data-title` | `BU Assistant` | `BU Admissions` | ชื่อผู้ช่วย AI ที่แสดงบนหัวกล่องแชต |
| `data-subtitle` | `พร้อมช่วยเหลือ 24 ชั่วโมง` | `สอบถามข้อมูลการสมัคร` | คำบรรยายสถานะใต้ชื่อผู้ช่วย |
| `data-welcome` | ข้อความต้อนรับมาตรฐาน | `สวัสดีครับ มีอะไรให้ช่วย...` | ข้อความทักทายแรกเมื่อเปิดแชต |
| `data-theme` | `#003366` (BU Blue) | `#b30006`, `#1e293b` | สีธีมหลักของปุ่มลอย, Header และ User Bubble |
| `data-position` | `bottom-right` | `bottom-left` | ตำแหน่งปุ่มลอย (ขวาล่าง หรือ ซ้ายล่าง) |
| `data-api-base` | Origin เดียวกับสคริปต์ | `https://jdev.bu.ac.th` | URL ของ Bot API Server |

### ตัวเลือกเพิ่มเติมผ่าน JavaScript (`window.BUChatConfig`)
หากต้องการกำหนด Suggestion Chips หรือส่งข้อมูลแบบ Dynamic:

```html
<script>
  window.BUChatConfig = {
    title: "BU IT Helpdesk",
    themeColor: "#003366",
    suggestionChips: [
      "ลืมรหัสผ่าน Wi-Fi / URSA",
      "ติดตั้ง VPN มหาวิทยาลัย",
      "เบอร์โทรติดต่อช่างคอม",
      "แจ้งปัญหาห้องแล็บ"
    ]
  };
</script>
<script src="https://jdev.bu.ac.th/widget.js" defer></script>
```

---

## 3. สถาปัตยกรรมและการทำงาน (Architecture)

1. **Shadow DOM Isolation**: 
   - องค์ประกอบและสไตล์ CSS ทั้งหมดของ Widget ถูกห่อหุ้มใน Shadow Root
   - ปลอดภัย 100% ไม่ถูก CSS ของเว็บหลักกวน และไม่ไปกระทบ Layout ใดๆ ของหน้าเว็บ
2. **Server-Sent Events (SSE) Streaming**:
   - ข้อความคำตอบของ AI ตอบกลับแบบ Real-time Typewriter Effect (พิมพ์ทีละตัวอักษร)
   - ไม่ต้องรอจบย่อหน้า รวดเร็วและประหยัด Bandwidth
3. **Guest Session & History Persistence**:
   - ผู้เยี่ยมชมเว็บไซต์สามารถถามได้ทันที ไม่ต้องล็อกอิน
   - ระบบสร้าง `sessionId` (UUID) อัตโนมัติและจัดเก็บใน `localStorage` บทสนทนายังคงอยู่ข้ามหน้าและข้ามการรีเฟรช
   - ผู้ใช้สามารถกดปุ่ม **"ล้างประวัติ (Clear Chat)"** เพื่อรีเซ็ตเริ่มสนทนาใหม่ได้ตลอดเวลา
4. **Security & Rate Limiting**:
   - จำกัดความถี่การถาม 15 ครั้ง/นาที ต่อ Session เพื่อป้องกัน Bot/Spam
   - CORS Allowlist อนุญาตเฉพาะโดเมน `*.bu.ac.th` และ `localhost`

---

## 4. REST & Streaming API Endpoints

- **`GET /widget.js`**: ให้บริการไฟล์สคริปต์ Widget (พร้อม CDN Caching)
- **`GET /widget-demo`**: หน้าเว็บสาธิตและทดสอบการใช้งานจริง
- **`GET /api/widget/config`**: ดึงข้อมูลคอนฟิกมาตรฐาน (ข้อความต้อนรับ, ชิปคำถาม)
- **`POST /api/widget/chat`**: สตรีมคำตอบผ่าน Server-Sent Events (`Accept: text/event-stream`)
- **`GET /api/widget/history?sessionId=...`**: ดึงประวัติบทสนทนาย้อนหลัง
- **`POST /api/widget/clear`**: ล้างประวัติการสนทนาของ Session ในฐานข้อมูล

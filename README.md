# KM Chatbot & Management Platform (KM Bot)

ระบบ Knowledge Management (KM) อัจฉริยะ พร้อม Chatbot รองรับช่องทาง **LINE Official Account**, **Telegram** และ **Web Chat (Open WebUI)** ขับเคลื่อนด้วยเทคโนโลยี **LightRAG** (Graph RAG ร่วมกับ Neo4j และ Qdrant Vector DB), มีระบบ **Admin Management Dashboard**, **Live Support** และเชื่อมต่อระบบยืนยันตัวตน **BU SSO (Keycloak)**

> 📖 **ต้องการอ่านคู่มือการใช้งานระบบอย่างละเอียด?**
> สามารถดูคู่มือสำหรับผู้ใช้งานทั่วไป, เจ้าหน้าที่ Live Support, แอดมินจัดการคลังความรู้ และผู้ดูแลระบบ ได้ที่ไฟล์ 👉 **[คู่มือการใช้งานระบบ (USER_MANUAL.md)](./USER_MANUAL.md)**

---

## 📑 สารบัญ (Table of Contents)
1. [สถาปัตยกรรมระบบ (Architecture Overview)](#-สถาปัตยกรรมระบบ-architecture-overview)
2. [ความต้องการของระบบ (Prerequisites)](#-ความต้องการของระบบ-prerequisites)
3. [ขั้นตอนการติดตั้งและเริ่มใช้งาน (Quick Start Deployment)](#-ขั้นตอนการติดตั้งและเริ่มใช้งาน-quick-start-deployment)
4. [การตั้งค่าคอนฟิกูเรชัน (Configuration Guide)](#-การตั้งค่าคอนฟิกูเรชัน-configuration-guide)
5. [การตั้งค่าการเชื่อมต่อภายนอก (External Integrations)](#-การตั้งค่าการเชื่อมต่อภายนอก-external-integrations)
   - [LINE Official Account Webhook](#1-line-official-account-webhook)
   - [Telegram Bot](#2-telegram-bot)
   - [Keycloak SSO Integration](#3-keycloak-sso-integration)
6. [พอร์ตและการเข้าถึงบริการ (Ports & Access URLs)](#-พอร์ตและการเข้าถึงบริการ-ports--access-urls)
7. [การบำรุงรักษาและคำสั่งที่มีประโยชน์ (Maintenance & Operations)](#-การบำรุงรักษาและคำสั่งที่มีประโยชน์-maintenance--operations)
8. [การสำรองข้อมูล (Backup & Restore)](#-การสำรองข้อมูล-backup--restore)
9. [การแก้ไขปัญหาที่พบบ่อย (Troubleshooting)](#-การแก้ไขปัญหาที่พบบ่อย-troubleshooting)

---

## 🏛 สถาปัตยกรรมระบบ (Architecture Overview)

ระบบประกอบด้วย 7 คอนเทนเนอร์หลักที่ทำงานร่วมกันผ่าน Docker Compose:

| Container Name | Service / Image | หน้าที่และรายละเอียด |
|---|---|---|
| `kmbot-caddy` | `caddy:alpine` | **Reverse Proxy & SSL**: จัดการ HTTPS (Port 80/443), Route ทราฟฟิกไปยัง Open WebUI (`/`), Admin Portal (`/manage`), และ Webhook (`/webhook`) พร้อมรองรับ Traefik/Coolify |
| `kmbot-bot` | Node.js (Express) | **Core Bot Engine & Admin Dashboard**: จัดการ Webhook (LINE/Telegram), ระบบ Admin Console (`/manage` และ Port 8443), Live Support และระบบ Dynamic System Settings บน MongoDB |
| `kmbot-openwebui` | `ghcr.io/open-webui/open-webui:main` | **Chat Interface**: หน้าต่างแชทสำหรับผู้ใช้งานทั่วไป พร้อม Central Chat Logger Filter ซิงค์ประวัติเข้า MongoDB อัตโนมัติ |
| `kmbot-lightrag` | LightRAG Service | **Knowledge Graph RAG Engine**: ประมวลผลเอกสาร สร้าง Graph Knowledge และค้นหาคำตอบระดับลึก |
| `kmbot-mongodb` | `mongo:latest` | **Primary Database**: บันทึก Chat Sessions, ประวัติการสนทนา, Live Support Tickets, Audit Logs และ Dynamic System Settings |
| `kmbot-neo4j` | `neo4j:5.26-community` | **Graph Database**: จัดเก็บ Entity, Relationship และ Knowledge Graph ของ LightRAG |
| `kmbot-qdrant` | `qdrant/qdrant:latest` | **Vector Database**: ค้นหาข้อความเชิงความหมาย (Semantic Search / Embedding Vector) |

```
                                [ Users / Clients ]
                                         │
                 ┌───────────────────────┴───────────────────────┐
                 ▼                                               ▼
         HTTPS (Port 443/80)                           HTTPS (Port 8443)
          [ kmbot-caddy ]                               [ kmbot-bot (Admin) ]
          │      │     │                                         │
          │      │     ▼                                         │
          │      │  /manage (Admin Dashboard)                    │
          │      ▼     │                                         │
          │  /webhook  ▼                                         │
          ▼      └─▶ [ kmbot-bot ] ◀─────────────────────────────┘
   [ Open WebUI ]   (Node.js Engine)
     (Port 8080)          │
          │      ┌────────┼─────────────────────────┐
          ▼      ▼        ▼                         ▼
      [ MongoDB ]   [ LightRAG ]               [ Neo4j ]
     (Port 27017)   (Port 9621)               (Port 7474/7687)
                           │
                           ▼
                      [ Qdrant ]
                   (Port 6333/6334)
```

---

## 💻 ความต้องการของระบบ (Prerequisites)

ก่อนเริ่มการติดตั้ง กรุณาตรวจสอบให้แน่ใจว่าเครื่องเซิร์ฟเวอร์มีคุณสมบัติต่อไปนี้:

1. **ระบบปฏิบัติการ**: Ubuntu 20.04/22.04/24.04 LTS, Debian 11/12, macOS หรือ Windows Server / Desktop (ที่มี Docker Desktop)
2. **ทรัพยากรเครื่องขั้นต่ำ (Minimum Hardware)**:
   - **CPU**: 4 vCPU ขึ้นไป (แนะนำ 8 vCPU)
   - **RAM**: 8 GB ขึ้นไป (แนะนำ 16 GB ขึ้นไปสำหรับ LightRAG + Neo4j + Vector DB)
   - **พื้นที่ดิสก์**: ว่างอย่างน้อย 30-50 GB (SSD แนะนำ)
3. **โปรแกรมที่จำเป็น**:
   - **Git**: สำหรับ Clone Repository
   - **Docker Engine**: Version 24.0+
   - **Docker Compose**: Version 2.20+ (`docker compose` v2)
4. **เครือข่ายและโดเมน**:
   - โดเมนเนม (FQDN) ที่ชี้ A Record มายัง IP ของเครื่องเซิร์ฟเวอร์ (เช่น `km.example.com`)
   - เปิดพอร์ต Firewall: **80/TCP**, **443/TCP**, และ **8443/TCP** (สำหรับ Admin Console)

---

## 🚀 ขั้นตอนการติดตั้งและเริ่มใช้งาน (Quick Start Deployment)

### 1. Clone Source Code จาก Git
```bash
git clone https://git.bu.ac.th/pornchai.s/kmbot.git
cd kmbot
```

### 2. เตรียมไฟล์การตั้งค่าสภาพแวดล้อม (.env)
คัดลอกไฟล์ต้นแบบ `.env.example` เป็น `.env`:
```bash
cp .env.example .env
```
เปิดไฟล์ `.env` ด้วย text editor (เช่น `nano .env` หรือ `vim .env`) และระบุค่าสำคัญดังนี้:
- `DOMAIN_NAME`: โดเมนของเซิร์ฟเวอร์ เช่น `km.bu.ac.th`
- `LOCAL_ADMIN_PASSWORD`: รหัสผ่านสำหรับเข้าสู่ระบบ Admin Console กรณีฉุกเฉิน / Standalone
- `LLM_API_KEY`: API Key ของ LLM (OpenAI, Gemini หรือ Gateway API)
- `LINE_CHANNEL_ACCESS_TOKEN` & `LINE_CHANNEL_SECRET`: (ถ้าใช้ LINE Bot)
- `TELEGRAM_BOT_TOKEN`: (ถ้าใช้ Telegram Bot)
- `KEYCLOAK_*`: (ถ้าใช้งานระบบ SSO)
*(ดูรายละเอียดคอนฟิกทั้งหมดในหัวข้อถัดไป)*

### 3. คำแนะนำสำหรับการ Deploy บน Coolify / Cloud PaaS
- หากใช้งานผ่าน **Coolify** หรือ Cloud PaaS อื่นๆ:
  - ในหน้า Environment Variables ของ Coolify ให้เปิดแท็บ **Developer View** แล้วคัดลอกเนื้อหาทั้งหมดจากไฟล์ `.env.example` มาวางได้ทันที
  - ระบุค่าตัวแปรสำคัญ เช่น `DOMAIN_NAME`, `LLM_API_KEY`, `LOCAL_ADMIN_PASSWORD` ฯลฯ
  - ในไฟล์ `docker-compose.yml` เวอร์ชัน `v1.1.1` ขึ้นไป มีการตั้งค่า Fallback รองรับ `.env.example` พร้อม Default Values ครบทุกตัวแปรหลัก ทำให้เริ่มระบบได้อย่างราบรื่นแม้ไม่ได้สร้างไฟล์ `.env` บนเซิร์ฟเวอร์
- หากรันบน VPS / Server ด้วยคำสั่ง Terminal:
  - ทำการคัดลอก `.env.example` เป็น `.env` ตามขั้นตอนข้างต้น แล้วแก้ไขค่าที่จำเป็น

### 4. สั่งเริ่มระบบด้วย Docker Compose
สั่ง Build อิมเมจและรันคอนเทนเนอร์ทั้งหมดในโหมด Background:
```bash
docker compose up -d --build
```

### 5. ตรวจสอบสถานะการทำงาน
```bash
docker compose ps
```
ทุกคอนเทนเนอร์ควรมีสถานะ `Up` หรือ `Up (healthy)`

ตรวจสอบ Log การทำงาน:
```bash
# ดู Log รวมทั้งหมด
docker compose logs -f

# ดู Log เฉพาะบริการ bot
docker compose logs -f bot

# ดู Log ของ Open WebUI
docker compose logs -f open-webui
```

---

## ⚙️ การตั้งค่าคอนฟิกูเรชัน (Configuration Guide)

ไฟล์ `.env` รวบรวมคอนฟิกูเรชันทั้งหมดของระบบ แยกเป็นหมวดหมู่ดังนี้:

### 1. Identity & System Settings
- `SYSTEM_NAME`: ชื่อระบบที่แสดงบนแถบ Header, Title และข้อความตอบกลับของ AI (เช่น `KM AI Assistant`)
- `LOCAL_ADMIN_PASSWORD`: รหัสผ่านสำหรับ Admin เข้าใช้งานหน้า Management Dashboard โดยตรง

### 2. Domain & Reverse Proxy
- `DOMAIN_NAME`: ชื่อ Fully Qualified Domain Name (เช่น `jdev.bu.ac.th`) ใช้สำหรับออก SSL Certificate ผ่าน Caddy อัตโนมัติ

### 3. LINE Official Account
- `LINE_CHANNEL_ACCESS_TOKEN`: Channel Access Token (Long-lived) จาก LINE Developers Console
- `LINE_CHANNEL_SECRET`: Channel Secret จาก LINE Developers Console

### 4. Telegram Bot
- `TELEGRAM_BOT_TOKEN`: Token ที่ได้รับจาก `@BotFather` บน Telegram

### 5. LLM Gateway & Models
- `LLM_BASE_URL`: Base URL ของ OpenAI-compatible API (เช่น `https://generativelanguage.googleapis.com/v1beta/openai/` หรือ OpenAI API)
- `LLM_API_KEY`: API Key สำหรับเรียกใช้งานโมเดล
- `LLM_MODEL_NAME`: ชื่อโมเดลหลัก (เช่น `gemini-2.5-flash` หรือ `gpt-4o-mini`)
- `EMBEDDING_MODEL_NAME`: ชื่อโมเดล Embedding (เช่น `text-embedding-004`)
- `BYPASS_AGENT_LLM`: กำหนดเป็น `false` เพื่อให้ Agent ทำงาน หรือ `true` เพื่อส่งต่อคำถามเข้า LightRAG โดยตรง

### 6. LightRAG Configuration
- `LIGHTRAG_API_URL`: URL ของ LightRAG Service (ค่ามาตรฐานภายใน Docker: `http://lightrag:9621`)
- `LIGHTRAG_API_KEY`: Secret Key สำหรับเรียกใช้งาน LightRAG API
- `LIGHTRAG_NEO4J_URI`: URI สำหรับต่อ Neo4j (เช่น `bolt://neo4j:7687`)
- `LIGHTRAG_NEO4J_USERNAME` / `PASSWORD`: ชื่อและรหัสผ่าน Neo4j
- `LIGHTRAG_QDRANT_URL`: URL ของ Qdrant Vector DB (เช่น `http://qdrant:6333`)

### 7. Databases
- `MONGODB_URL`: Connection string ของ MongoDB (เช่น `mongodb://mongodb:27017`)
- `MONGODB_DB_NAME`: ชื่อฐานข้อมูล (ค่ามาตรฐาน: `kmbot`)

### 8. Keycloak SSO (Authentication)
- `KEYCLOAK_SERVER_URL`: URL ของ Keycloak (เช่น `https://sso.bu.ac.th`)
- `KEYCLOAK_REALM`: Realm Name
- `KEYCLOAK_CLIENT_ID`: Client ID สำหรับ Web Admin
- `KEYCLOAK_CLIENT_SECRET`: Client Secret จาก Keycloak
- `KEYCLOAK_REDIRECT_URI`: Callback URL (เช่น `https://jdev.bu.ac.th:8443/auth/callback`)

---

## 🔗 การตั้งค่าการเชื่อมต่อภายนอก (External Integrations)

### 1. LINE Official Account Webhook
1. เข้าไปที่ [LINE Developers Console](https://developers.line.biz/)
2. เลือก Provider และ Messaging API Channel ของคุณ
3. ในแท็บ **Messaging API**:
   - **Webhook URL**: ระบุ `https://<YOUR_DOMAIN>/webhook`
   - กดปุ่ม **Verify** เพื่อทดสอบความถูกต้อง (ต้องขึ้น Success)
   - เปิดสวิตช์ **Use Webhook** เป็น **ON**
   - ปิด **Auto-reply messages** ในหน้า LINE Official Account Manager เพื่อไม่ให้ตอบซ้ำกับบอท

### 2. Telegram Bot
1. เปิด Telegram ค้นหาบอท `@BotFather`
2. ส่งคำสั่ง `/newbot` และทำตามขั้นตอนเพื่อตั้งชื่อและรับ HTTP API Token
3. นำ Token ที่ได้มากรอกใน `TELEGRAM_BOT_TOKEN` ในไฟล์ `.env`
4. เมื่อสั่งรันคอนเทนเนอร์ `bot` ระบบจะทำการลงทะเบียน Webhook ไปยัง Telegram ให้อัตโนมัติ

### 3. Keycloak SSO Integration
1. เข้าสู่ Keycloak Admin Console
2. เลือก Realm ที่ต้องการใช้งาน
3. สร้าง Client ID ใหม่ (เช่น `kmbot-admin`)
4. ตั้งค่า Client:
   - **Client Protocol**: `openid-connect`
   - **Access Type**: `confidential`
   - **Valid Redirect URIs**: `https://<YOUR_DOMAIN>:8443/auth/callback`
   - **Web Origins**: `https://<YOUR_DOMAIN>:8443`
5. ไปที่แท็บ **Credentials** คัดลอกค่า **Client Secret** มากรอกในไฟล์ `.env`

---

## 🌐 พอร์ตและการเข้าถึงบริการ (Ports & Access URLs)

| บริการ / หน้าจอ | พอร์ต | URL สำหรับเข้าถึง | คำอธิบาย |
|---|---|---|---|
| **Web Chat (Open WebUI)** | 443 / 80 | `https://<YOUR_DOMAIN>/` | หน้าจอแชทสำหรับผู้ใช้งานทั่วไป |
| **Admin Management Console (แนะนำ)** | 443 / 80 | `https://<YOUR_DOMAIN>/manage` | ระบบจัดการ KM, Dashboard, Live Support และ Dynamic Settings (เข้าผ่าน Subpath ไม่ต้องเปิดพอร์ตเพิ่ม) |
| **Admin Management Console (พอร์ตเดิม)** | 8443 | `https://<YOUR_DOMAIN>:8443/login` | เข้าใช้งานหน้า Admin ผ่านพอร์ต 8443 ตรง (Backward compatible) |
| **LINE / Telegram Webhook** | 443 / 80 | `https://<YOUR_DOMAIN>/webhook` | จุดรับข้อมูล Webhook สำหรับ LINE Messaging API |
| **LightRAG API** | 9621 | `http://<IP>:9621` *(หรือเรียกภายใน Docker)* | API สำหรับ Query และ Index ข้อมูลความรู้ |
| **Neo4j Browser** | 7474 | `http://localhost:7474` | เครื่องมือเปิดดู Knowledge Graph (Localhost only) |
| **Qdrant Dashboard** | 6333 | `http://localhost:6333/dashboard` | เครื่องมือตรวจสอบ Vector Index (Localhost only) |

> [!TIP]
> **ตั้งแต่เวอร์ชัน v1.1.1 เป็นต้นไป (และ v1.1.0+)**: แนะนำให้เข้าใช้งานหน้าจัดการแอดมินผ่าน URL `https://<YOUR_DOMAIN>/manage` ซึ่งทำงานผ่าน Reverse Proxy พอร์ต 80/443 มาตรฐาน ทำให้สะดวกต่อการ Deploy บน Coolify / Cloud โดยไม่ต้องเปิดพอร์ต 8443 เพิ่มเติมบน Firewall ของเซิร์ฟเวอร์ และเข้าใช้งานหน้า KM Management (LightRAG) ได้อย่างราบรื่นแบบ Seamless Auto-Authentication

---

## 🛠 การบำรุงรักษาและคำสั่งที่มีประโยชน์ (Maintenance & Operations)

### การอัปเดตเวอร์ชันใหม่จาก Git
```bash
# ดึงโค้ดล่าสุดจาก Git
git pull origin main

# สั่ง Rebuild และเริ่มคอนเทนเนอร์ใหม่อย่างปลอดภัย (ข้อมูลใน Volume ไม่หาย)
docker compose up -d --build
```

### การสั่ง Re-index เอกสารใน LightRAG ผ่าน Admin Dashboard
- เข้าสู่ระบบ Admin Dashboard ที่ `https://<YOUR_DOMAIN>/manage`
- ไปที่เมนู **KM Management**
- สามารถอัปโหลดไฟล์เอกสาร (PDF, TXT, DOCX, CSV) หรือกดสั่ง Index ข้อมูลใหม่ได้ทันที

### การดูสถานะและปริมาณการใช้ทรัพยากร
```bash
docker stats
```

---

## 💾 การสำรองข้อมูล (Backup & Restore)

ข้อมูลสำคัญทั้งหมดถูกเก็บไว้ใน Docker Named Volumes:
- `linemcp_mongodb_data`: ข้อมูลประวัติการคุย, การตั้งค่า, Live Support
- `linemcp_neo4j_data`: ข้อมูล Graph Database
- `linemcp_qdrant_data`: ข้อมูล Vector Index
- `linemcp_lightrag_data`: เอกสารดิบและ Cache ของ LightRAG

### การสำรองข้อมูล MongoDB
```bash
# ส่งออกข้อมูลทั้งหมดของ kmbot database
docker exec -t kmbot-mongodb mongodump --db kmbot --out /data/db/backup_$(date +%F)
```

### การกู้คืนข้อมูล MongoDB
```bash
docker exec -t kmbot-mongodb mongorestore --db kmbot /data/db/backup_<DATE>/kmbot
```

---

## ❓ การแก้ไขปัญหาที่พบบ่อย (Troubleshooting)

### 1. SSL Certificate ไม่ผ่าน / เข้าเว็บผ่าน HTTPS ไม่ได้
- ตรวจสอบว่าพอร์ต 80 และ 443 ชี้มาที่เซิร์ฟเวอร์จริงและไม่มี Firewall บล็อก
- ตรวจสอบ Log ของ Caddy:
  ```bash
  docker compose logs caddy
  ```
- หากทดสอบบนเครื่อง Local/LAN ให้แก้ไข `Caddyfile` ให้ใช้ `tls internal` แทน Let's Encrypt

### 2. การอัปเดตการตั้งค่าใน Configuration Manager (Dynamic Hot-Reload)
- ระบบในเวอร์ชัน `v1.1.1` ทำงานด้วยระบบ Dynamic Settings โดยบันทึกการตั้งค่าลง MongoDB (`settings` collection)
- ตัว Bot Engine และโมดูลต่างๆ จะ Hot-Reload ดึงค่าใหม่มาใช้งานทันทีโดย**ไม่ต้อง Restart คอนเทนเนอร์** และไม่จำเป็นต้องเปิดสิทธิ์เข้าถึง Docker Socket บน Host อีกต่อไป

### 3. ข้อความจาก Open WebUI ไม่บันทึกลงใน Audit Logs / Live Support
- คอนเทนเนอร์ `open-webui` จะรันสคริปต์ `install_webui_filter.py` อัตโนมัติเมื่อเริ่มระบบ เพื่อติดตั้ง Filter `central_chat_logger`
- ตรวจสอบการทำงานของ Filter:
  ```bash
  docker compose logs open-webui | grep -i "filter"
  ```
- หรือสั่งติดตั้งซ้ำด้วยคำสั่ง:
  ```bash
  docker exec -it kmbot-openwebui python /app/install_webui_filter.py
  ```

### 4. สั่ง `docker compose up` แล้วแจ้ง Error Volume Not Found
- ตรวจสอบให้แน่ใจว่าได้ดึงไฟล์ `docker-compose.yml` เวอร์ชันล่าสุด ซึ่งได้ปลด `external: true` ออกแล้ว ทำให้ Docker Compose สร้าง Volume ใหม่ให้อัตโนมัติในเครื่องใหม่ทันที

---

## 📝 บันทึกการเปลี่ยนแปลง (Release Notes)

### Version 1.1.1
- **Seamless KM Management Console**: ปรับระบบล็อกอิน LightRAG WebUI แบบ Embedded ให้ส่ง Session อัตโนมัติ ไม่ต้องกรอกชื่อผู้ใช้/รหัสผ่านซ้ำซ้อน และแก้ปัญหาหน้าจอค้าง `connecting to KM console`
- **Express Reverse Proxy Streaming**: ปรับ Proxy รองรับ Server-Sent Events (SSE) และ Streaming Responses โดยไม่บัฟเฟอร์ค้าง
- **Coolify & Cloud PaaS Deployment Ready**: รองรับการอ่าน Environment file fallback ทั้ง `.env` และ `.env.example` พร้อมค่า Default Parameters ปลอดภัยใน `docker-compose.yml`
- **Dynamic Settings Hot-Reload**: บันทึกและดึงค่าคอนฟิกจาก MongoDB โดยตรง ไม่ต้องพึ่งพาการสั่ง Docker restart ผ่าน host socket
- **Default Domain Sanitization**: ปรับตัวแปร Domain ค่าเริ่มต้นใน Compose และ .env ให้เป็น `your_domain` เพื่อความปลอดภัย

---

## 👥 ผู้พัฒนาและการสนับสนุน (Contributors & Support)
พัฒนาและดูแลโดยทีมพัฒนาระบบ KM Chatbot
หากพบปัญหาหรือต้องการความช่วยเหลือ สามารถเปิด Issue บน Git หรือติดต่อผู้ดูแลระบบเครือข่าย

# Discord Ticket Panel Bot (Components V2)

บอท Discord Ticket Panel สไตล์เรียบหรูแบบ **Components V2** (แบนเนอร์เต็มกรอบ + เส้นคั่น + ปุ่ม Secondary 3 ปุ่ม: `Ask a question`, `Promotion`, `Purchase`) สร้างด้วย `discord.js` v14 พร้อมรองรับการ Deploy บน **Render**

## ฟีเจอร์
- **Components V2 Ticket Panel**: แสดงรูปแบนเนอร์ + เส้นคั่น + 3 ปุ่ม (`Ask a question`, `Promotion`, `Purchase`) สวยงามเหมือนในรูปตัวอย่าง
- **แยก Category อัตโนมัติตามปุ่ม**: ตั้งค่า Category ID แยกได้ทั้ง 3 หมวดหมู่ (หรือใช้ Category กลาง)
- **สิทธิ์ปลอดภัย**: มองเห็นเฉพาะผู้เปิด Ticket และยศแอดมิน/ทีมงาน (`STAFF_ROLE_IDS`)
- **กันเปิดห้องซ้ำ**: แจ้งเตือนพร้อมลิงก์ห้องเดิมหากมี Ticket หมวดเดียวกันเปิดอยู่แล้ว
- **จัดการห้องครบ**: ปุ่ม `Close Ticket` (ล็อกสิทธิ์เจ้าของห้อง), `Reopen` (เปิดกลับมาใหม่), `Delete Ticket` (มีหน้ายืนยันก่อนลบ), และคำสั่ง `/ticket-add` `/ticket-remove`

## วิธีตั้งค่าและรันบนเครื่อง

1. **ติดตั้ง Dependencies**
   ```bash
   npm install
   ```

2. **ตั้งค่าไฟล์ `.env`**
   คัดลอก `.env.example` เป็น `.env` แล้วกรอกข้อมูล:
   - `DISCORD_TOKEN`: Token ของบอทจาก [Discord Developer Portal](https://discord.com/developers/applications)
   - `CLIENT_ID`: Application ID ของบอท
   - `GUILD_ID`: ID เซิร์ฟเวอร์ Discord ของคุณ (ช่วยให้ Slash Command แสดงทันที)
   - `CATEGORY_QUESTION_ID`, `CATEGORY_PROMOTION_ID`, `CATEGORY_PURCHASE_ID`: ID ของ Category ที่อยากให้เปิดห้อง Ticket
   - `STAFF_ROLE_IDS`: ID ยศแอดมิน/ทีมงาน (ใส่หลายยศคั่นด้วย `,`)
   - `EMOJI_QUESTION`, `EMOJI_PROMOTION`, `EMOJI_PURCHASE`: ใส่อิโมจิของเซิร์ฟเวอร์คุณได้ เช่น `<:question:123456789012345678>` เพื่อให้ได้ไอคอนสีขาว-ดำสไตล์เดียวกับรูปตัวอย่าง
   - `BANNER_URL`: ลิงก์รูปแบนเนอร์ (ถ้าเว้นว่าง บอทจะใช้ไฟล์ `assets/ticket-banner.png` อัตโนมัติ)

3. **เชิญบอทเข้าเซิร์ฟเวอร์**
   ใน Discord Developer Portal -> OAuth2 -> URL Generator:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Manage Channels`, `Manage Roles`, `View Channels`, `Send Messages`, `Manage Messages`, `Attach Files`, `Embed Links`, `Read Message History`

4. **รันบอท**
   ```bash
   npm start
   ```

5. **ส่ง Ticket Panel เข้าห้อง**
   พิมพ์คำสั่ง `/ticket-panel` ในเซิร์ฟเวอร์ Discord ได้เลย!

## วิธี Deploy ขึ้น Render
1. อัปโหลดโฟลเดอร์นี้ขึ้น GitHub Repo
2. ไปที่ Render -> **New +** -> **Web Service** (หรือใช้ `render.yaml` Blueprint)
3. ตั้งค่า Build Command: `npm install`, Start Command: `npm start`
4. เพิ่ม Environment Variables ตามไฟล์ `.env.example` แล้วกด Deploy

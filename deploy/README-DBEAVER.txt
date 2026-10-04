ติดตั้ง MySQL ใหม่ + DBeaver บน Ubuntu
ตั้งแต่สร้าง container แยกจาก RCS จนต่อ DBeaver ใช้ได้
ใช้กับเครื่องที่ยังไม่มี mysql-ait หรือยังไม่มี DBeaver

ชุดนี้เป็นของ Marco เท่านั้น ไม่ใช้ร่วมกับ MySQL ของ RCS และไม่ยุ่ง RCS

MySQL ใหม่ (ต้องใช้)
  โฟลเดอร์       /home/rcs-user/deploy/aitech-mysql
  ชื่อ container  mysql-ait
  Host           127.0.0.1
  Port           3307
  Database       aitech_db
  User           aitech
  Password       123456

MySQL เดิมของ RCS (ห้ามใช้)
  Port 3306
  อย่าเชื่อม อย่าแก้ อย่า stop อย่าลบ อย่าเอาเข้า compose นี้

ห้าม
- อย่า docker-compose down ที่โฟลเดอร์ RCS / deploy/conf
- อย่า docker stop mysql / rcs
- อย่าใช้พอร์ต 3306
- อย่าเชื่อม mysql-ait เข้า Docker network ของ RCS
- อย่าเปิดไฟร์วอลล์พอร์ต 3307 ออกนอกเครื่อง
- อย่าสร้าง DBeaver connection ที่พอร์ต 3306 แม้ต่อติด

ถ้าเครื่องมีแค่คำสั่ง docker-compose (มีขีด) ให้ใช้แบบนั้น
ถ้าขึ้น compose is not a docker command ให้ใช้ sudo docker-compose

เลือกจุดเริ่ม
  ยังไม่มี mysql-ait  = ทำขั้น 1 ถึง 7 ทั้งชุด
  มี mysql-ait แล้ว   = ข้ามไปขั้น 5 (ลง DBeaver)

================================================
1) ตรวจของเดิมก่อนสร้างของใหม่
================================================
  sudo docker ps --format "table {{.Names}}\t{{.Ports}}"
  sudo ss -tlnp | grep -E "3306|3307|8081"

ถูก      เห็น RCS / MySQL 3306 / เว็บ RCS 8081 ตามเดิม
         3307 ยังไม่มี = พร้อมสร้าง MySQL ใหม่
ผิดปกติ  ไม่เห็น 3306 หรือ 8081 = RCS ยังไม่ขึ้น อย่า down อะไร
         เห็น mysql-ait และ 3307 แล้ว = มีของใหม่อยู่แล้ว ไปขั้น 5
         อย่าไป stop container ที่ชื่อ mysql โดยไม่มี -ait

จำชื่อ container ของ RCS ไว้ ห้ามแตะชื่อนั้นต่อ

================================================
2) สร้างโฟลเดอร์แยกจาก RCS
================================================
  mkdir -p /home/rcs-user/deploy/aitech-mysql
  cd /home/rcs-user/deploy/aitech-mysql
  pwd

ถูก      /home/rcs-user/deploy/aitech-mysql
ผิดปกติ  อยู่โฟลเดอร์ RCS / deploy/conf = ออกทันที อย่า up ที่นั่น

================================================
3) สร้างไฟล์ docker-compose ของ MySQL ใหม่
================================================
ถ้ามีไฟล์จากชุดติดตั้ง ให้คัดลอก

  # ตัวอย่าง ถ้าวางไฟล์ไว้บน Desktop
  cp ~/Desktop/aitech-mysql/docker-compose.yml /home/rcs-user/deploy/aitech-mysql/

ถ้ายังไม่มีไฟล์ ให้สร้างใหม่

  nano /home/rcs-user/deploy/aitech-mysql/docker-compose.yml

วางทั้งไฟล์นี้ เซฟ Ctrl+O Enter  ออก Ctrl+X

version: "3.8"

services:
  mysql-ait:
    image: mysql:8.0
    container_name: mysql-ait
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: aitech_db
      MYSQL_USER: aitech
      MYSQL_PASSWORD: 123456
      MYSQL_ROOT_PASSWORD: 123456
    ports:
      - "127.0.0.1:3307:3306"
    volumes:
      - ./data:/var/lib/mysql
    command: --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci --default-authentication-plugin=mysql_native_password

ตรวจไฟล์

  grep -n "3307\|3306\|mysql-ait\|container_name" docker-compose.yml
  pwd

ถูก      pwd ยังเป็น /home/rcs-user/deploy/aitech-mysql
         เห็น container_name: mysql-ait
         เห็น "127.0.0.1:3307:3306"  = เครื่องนี้ใช้ 3307, ในกล่องใช้ 3306
ผิดปกติ  เห็น "3306:3306" = จะชน RCS ห้าม up
         โฟลเดอร์เป็นของ RCS = ห้าม up

================================================
4) เปิด MySQL ใหม่  (เฉพาะโฟลเดอร์นี้)
================================================
ยืนยันอีกครั้งว่าไม่ได้อยู่โฟลเดอร์ RCS

  pwd
  ls docker-compose.yml

จากนั้นเปิดเฉพาะกล่องใหม่

  sudo docker-compose up -d

รอประมาณ 20 วินาที แล้วตรวจทั้งของใหม่และของ RCS

  sudo docker-compose ps
  sudo docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
  sudo ss -tlnp | grep -E "3306|3307|8081"

ถูก      ในโฟลเดอร์นี้ ps เห็น mysql-ait = running หรือ healthy
         docker ps เห็น mysql-ait และ 127.0.0.1:3307->3306/tcp
         3306 และ 8081 ยังอยู่เหมือนเดิม = RCS ไม่ถูกแตะ
ผิดปกติ  Bind for 0.0.0.0:3306 หรือ 3306 already in use = ไปชน RCS แล้ว
         แก้ compose ให้เป็น 127.0.0.1:3307:3306 แล้ว up ใหม่ที่โฟลเดอร์นี้เท่านั้น
         ชื่อ rcs / mysql เดิมหาย = ไป down ผิดโฟลเดอร์ หยุดทันที
         Cannot connect to the Docker daemon = Docker ยังไม่ขึ้น
         image mysql:8.0 pull ไม่ได้ = เครื่องออกเน็ตไม่ได้ ต้องมี image ก่อน

ดู log กล่องใหม่

  sudo docker logs --tail=30 mysql-ait

ถูก      ready for connections
ผิดปกติ  วน restart / Access denied ตอนสร้างเอง = ลบ volume เฉพาะโฟลเดอร์นี้เมื่อยังไม่มีข้อมูล
         อย่าไปลบ volume ของ RCS

ถ้ายังไม่ขึ้นและยังไม่มีข้อมูลใน ./data จริงๆ ถึงจะล้างเฉพาะของใหม่

  pwd
  # ต้องเป็น /home/rcs-user/deploy/aitech-mysql เท่านั้น
  sudo docker-compose down
  sudo rm -rf ./data
  sudo docker-compose up -d

ห้ามลง ที่โฟลเดอร์ RCS
ห้าม docker stop mysql ที่ไม่มี -ait
ห้าม docker network connect ไปเน็ตของ RCS

หลังรีบูตเครื่อง mysql-ait ขึ้นเองเพราะ restart: unless-stopped
ถ้าไม่ขึ้น ให้เปิดเฉพาะโฟลเดอร์นี้

  cd /home/rcs-user/deploy/aitech-mysql
  sudo docker-compose up -d

================================================
5) ติดตั้ง DBeaver Community  (เครื่องที่ยังไม่มี)
================================================
วิธี A  วางไฟล์ .deb บน Desktop แล้วติดตั้ง

  cd ~/Desktop
  ls dbeaver-ce*.deb
  sudo apt update
  sudo apt install -y ./dbeaver-ce*_amd64.deb

ถูก      ไม่มี error แล้วเปิดโปรแกรม DBeaver ได้จากเมนู
ผิดปกติ  No such file = ยังไม่มีไฟล์ .deb บน Desktop
         ขึ้น dependency = รัน sudo apt -f install แล้วติดตั้งซ้ำ

วิธี B  เครื่องออกเน็ตได้ ใช้ snap

  sudo snap install dbeaver-ce

ถูก      dbeaver-ce จาก snap ติดตั้งแล้ว
ผิดปกติ  snap not found / ไม่มีเน็ต = ใช้วิธี A

เปิดโปรแกรมชื่อ DBeaver หรือ DBeaver Community
ครั้งแรกถ้าขึ้น Download driver files ให้กด Download
ต้องมีเน็ตครั้งเดียวเพื่อโหลดไดรเวอร์ MySQL

ถูก      ขึ้นหน้าต่าง Database Navigator
ผิดปกติ  Driver download failed = ต่อเน็ตแล้วกด Download ซ้ำ
         อย่าไปโหลดไดรเวอร์ของ RCS

================================================
6) สร้าง connection ไป MySQL ใหม่
================================================
ใน DBeaver
  Database → New Database Connection
  เลือก MySQL  แล้ว Next

ใส่ค่านี้เท่านั้น
  Server Host    127.0.0.1
  Port           3307
  Database       aitech_db
  Username       aitech
  Password       123456
  Save password  ติ๊กได้

อย่าใส่
  127.0.0.1:3306
  localhost:3306
  ฐานของ RCS เช่น rum / rcs / lx

กด Test Connection

ถูก      Connected แล้วกด Finish
ผิดปกติ  Connection refused :3307 = mysql-ait ยังไม่รัน กลับไปขั้น 4
         Connection refused :3306 หรือต่อติดที่ 3306 = ต่อผิด RCS ยกเลิกทันที
         Access denied = รหัสไม่ใช่ aitech / 123456
         Unknown database aitech_db = ต่อถูกพอร์ตแต่ชื่อฐานผิด อย่าไปสร้างทับของ RCS

================================================
7) ตรวจว่าเข้าฐานถูกชุด แล้วจบการติดตั้ง
================================================
เปิด connection ที่สร้างไว้
เปิดโฟลเดอร์ Databases → aitech_db → Tables

ถูก      เห็นฐาน aitech_db
         ตารางอาจยังว่าง ถ้าเว็บ Marco ยังไม่เคยขึ้นครั้งแรก
         หลังเว็บขึ้นควรเห็น amr_*
         หลัง Control ขึ้นควรเห็น con_*
ผิดปกติ  เห็นแต่ตารางของ RCS = ต่อพอร์ต 3306 แล้ว ลบ connection นั้นทิ้ง
         Databases ว่างทั้งก้อน = ต่อผิดฐาน ตรวจว่าเป็น aitech_db ที่ 3307

ดูพอร์ตใน connection อีกครั้ง
  คลิกขวา connection → Edit Connection
  ต้องเป็น 127.0.0.1 และ 3307

ตรวจทั้งระบบหลังติดตั้งจบ

  sudo docker ps --format "table {{.Names}}\t{{.Ports}}"
  sudo ss -tlnp | grep -E "3306|3307|8081"

ถูก      mysql-ait ที่ 3307 อยู่
         RCS ที่ 3306 และ 8081 ยังอยู่
ผิดปกติ  ของ RCS หาย = ไปแตะผิดที่

================================================
8) รัน SQL ครั้งเดียว  (ติดตั้ง Control ครั้งแรกเท่านั้น)
================================================
อัปเดตเครื่องที่ตารางมีอยู่แล้ว ไม่ต้องรันซ้ำ

ใน DBeaver เลือกฐาน aitech_db
กด SQL Editor → New SQL Script
วางคำสั่งนี้ แล้ว Execute

CREATE TABLE IF NOT EXISTS con_amr_order_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  seq INT NOT NULL,
  object_kind VARCHAR(32) NOT NULL,
  object_name VARCHAR(255) NOT NULL DEFAULT '',
  payload_json LONGTEXT NOT NULL,
  result_json LONGTEXT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'complete',
  started_at DATETIME NULL,
  completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NULL,
  window_key VARCHAR(64) NOT NULL DEFAULT 'main',
  window_name VARCHAR(64) NOT NULL DEFAULT 'main',
  source VARCHAR(16) NOT NULL DEFAULT 'run',
  source_id INT NOT NULL DEFAULT 0,
  INDEX idx_order_id (order_id),
  INDEX idx_order_seq (order_id, seq),
  INDEX idx_object_kind (object_kind),
  INDEX idx_completed_at (completed_at),
  INDEX idx_window_key (window_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ถูก      Query OK หรือ table already exists
         รีเฟรช Tables แล้วเห็น con_amr_order_history
ผิดปกติ  Can't connect ที่ 3306 = ต่อผิด RCS
         รันบนฐานอื่นที่ไม่ใช่ aitech_db = ยกเลิก อย่าบันทึก

ตาราง con_* ที่เหลือโปรแกรม Control สร้างเองหลังรันติด

================================================
9) คำสั่งใช้ประจำของ MySQL ใหม่
================================================
ดูสถานะ
  cd /home/rcs-user/deploy/aitech-mysql
  sudo docker-compose ps
  sudo docker ps --format "table {{.Names}}\t{{.Ports}}" | grep mysql-ait

เปิด
  cd /home/rcs-user/deploy/aitech-mysql
  sudo docker-compose up -d

หยุดเฉพาะ MySQL ใหม่  (ไม่แตะ RCS)
  cd /home/rcs-user/deploy/aitech-mysql
  sudo docker-compose down

ถูก      หยุดแค่ mysql-ait, พอร์ต 3306 และ 8081 ยังอยู่
ผิดปกติ  down จากโฟลเดอร์ RCS = ผิด หยุดทันที

ดู log
  sudo docker logs -f --tail=80 mysql-ait
ออกจากดู log = Ctrl+C (ไม่ปิด MySQL)

เปิด DBeaver
เชื่อมต่อ aitech_db ที่ 127.0.0.1:3307
ดูตาราง / รัน SQL ตามต้องการ
ปิดโปรแกรมได้เลย MySQL ยังรันต่อ ไม่ต้อง stop container

อย่าทำจาก DBeaver
- Drop database ของ RCS
- แก้พอร์ต 3306
- docker stop จากหน้า SQL

================================================
สรุปสั้น
================================================
สร้างโฟลเดอร์ /home/rcs-user/deploy/aitech-mysql แยกจาก RCS
up เฉพาะโฟลเดอร์นั้น ได้กล่อง mysql-ait พอร์ต 3307
RCS ยังใช้ 3306 ตามเดิม
ลง DBeaver แล้วต่อ 127.0.0.1:3307 ฐาน aitech_db ผู้ใช้ aitech
เห็น 3307 คู่กับ 3306/8081 พร้อมกัน = ติดตั้งถูกและไม่ยุ่ง RCS
ต่อพอร์ต 3306 หรือฐาน RCS = ผิด ยกเลิก

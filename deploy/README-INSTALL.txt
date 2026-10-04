ติดตั้ง / อัปเดต Marco บน Ubuntu
วางไฟล์บน Desktop แล้วเปิด Terminal

สรุปสถานะเครื่องนี้ (ติดตั้งครั้งแรกสำเร็จ 2026-09-21)
  หมวดที่ใช้     F0 → F2 → F3 → B1 → B2 → B3
  เว็บ Marco     http://127.0.0.1:8085   docker api+web  healthy
  Control        control-amr / control-iot  active (running)  enabled
  MySQL Marco    mysql-ait  Up  127.0.0.1:3307→3306  ฐาน aitech_db
  RCS            rcs / nginx / mysql:3306  ยัง Up ไม่ถูกแตะ
  Settings RCS   ต้องเป็น IP ของเซิร์ฟเวอร์ เช่น http://192.168.1.136:4333/api
                 อย่าใช้ 127.0.0.1 (api ใน Docker ต่อไม่ถึง)
                 อย่าใช้ค่าตัวอย่าง 172.29.28.201
  เครื่องไม่มีเน็ต  ห้าม docker-compose build บน Ubuntu
                 ใช้ marco-api-web.tar จาก Windows ตาม F0

เครื่องที่กำลังติดตั้ง (ใช้งานจริง)
  IP หลัก       192.168.1.136   บน eno8403  (วงติดตั้ง / LAN ในเครื่อง)
  IP โรงงาน     10.112.68.6     (หลังเสียบสายลูกค้า — ตรวจด้วย hostname -I)
  IP อื่น       192.168.99.11   ZeroTier   และ 172.x.x.1 = สะพาน Docker
  SSH           rcs-user@192.168.1.136   หรือ  ssh maco
  บัญชี         rcs-user
  บ้าน          /home/rcs-user
  เว็บ          /home/rcs-user            พอร์ต 8085
  Control       /home/rcs-user/deploy/control-amr
                /home/rcs-user/deploy/control-iot
  MySQL Marco   mysql-ait  127.0.0.1:3307  ฐาน aitech_db
  เครื่องนี้ไม่มีเน็ต  ต้อง docker load marco-api:local / marco-web:local จาก Windows
                 อย่า npm ci / docker-compose build บน Ubuntu

พอร์ตที่มีอยู่แล้วบนเครื่องนี้  (ห้ามชน ห้าม stop)
  3306    mysql          MySQL ของ RCS
  3307    mysql-ait      MySQL ของ Marco  ฟังแค่ 127.0.0.1
  4333    nginx          RCS API
  4338    nginx          RCS
  6379    redis
  6666    rcs            UDP
  7777    amr-calling-dashboard
  8000    AMR_Middleware
  8081    rcs            เว็บ RCS
  8082    rcs
  9000    maco
  9090    lcdp
  9202    eqpt
  9204    rcs
  9504    lcdp
  9527    eqpt

พอร์ตของ Marco
  8085    เว็บ Marco เปิดออกโฮสต์
  4000    API ใน Docker เท่านั้น  ห้ามเปิดออกโฮสต์
  Control AMR / IOT ไม่เปิดพอร์ตเว็บ
          ต่อ DB ที่ 127.0.0.1:3307
          heartbeat ที่ http://127.0.0.1:8085

เสียบสาย LAN โรงงาน
  ไม่ต้องหยุด Marco / RCS ก่อนเสียบ
  พอร์ตคนละเครื่องบน LAN ไม่ชนกัน  กังวล IP ซ้ำมากกว่า
  หลังเสียบตรวจ  hostname -I  และว่า IP หลักยังถูกต้อง
  จากคอมโรงงานเปิด  http://<IP-โรงงาน>:8085  และ :8081

ตรวจพอร์ตทั้งหมดบนเครื่องนี้
  hostname -I
  sudo ss -tlnp
  sudo docker ps --format "table {{.Names}}\t{{.Ports}}"

เลือกหมวด
  A = เครื่องนี้ติดตั้ง Marco ไว้แล้ว ต้องการอัปเดต
  B = เครื่องใหม่ ยังไม่เคยติดตั้ง Marco
  C = คำสั่งใช้ประจำหลังติดตั้งแล้ว (เปิด หยุด ดูสถานะ ดู log)
  แก้ที่เจอแล้ว = หมวด "สรุปวิธีแก้ที่เจอบนเครื่องโรงงาน" ด้านล่าง
  DBeaver = ดูไฟล์ README-DBEAVER.txt  (ลง MySQL ใหม่แยก RCS + ลง DBeaver)
  F = ทำไฟล์ .gz และ image บน Windows (ก่อนส่งโรงงาน)
อย่าทำทั้ง A และ B ในรอบเดียว

ไฟล์ที่ใช้
  marco-api-web.tar      = image เว็บที่ build บน Windows (marco-api:local + marco-web:local)
  aitech-web.tar.gz      = ซอร์สเว็บ + compose + deploy  (ไม่ build npm บน Ubuntu)
  aitech-locked.tar.gz   = Control AMR + Control IOT (binary ล็อก ไม่ใช้ dotnet run)
  docker-compose.yml     = ต้องมี image: marco-api:local และ marco-web:local

ลำดับติดตั้งเครื่องใหม่ที่ไม่มีเน็ต
  F0 โหลด image → F2 แพ็กเว็บ → F3 แพ็ก Control → ส่ง Desktop → หมวด B
  B3 = chmod 600 ไฟล์ .env  ทำได้ทันทีหลังระบบขึ้น  ไม่ใช่การลบไฟล์แพ็ก
  หมวด D = ลบ .gz / marco-api-web.tar บน Desktop หลังชัวร์ 1-2 วัน
  ไฟล์ .env ที่ล็อกแล้ว ห้ามลบ  ยังต้องใช้ตอนอัปเดตหมวด A

เครื่องโรงงานนี้เว็บอยู่ที่ /home/rcs-user
ไม่ได้อยู่ที่ /home/rcs-user/deploy/aitech-web
อย่า cd ไป aitech-web ถ้ายังไม่มีโฟลเดอร์นั้น

ห้าม
- อย่า docker-compose down ที่โฟลเดอร์ RCS / deploy/conf
- อย่า docker stop mysql / rcs / mysql-ait
- อย่าใช้ MySQL พอร์ต 3306 ของเว็บ Marco (เว็บใช้ mysql-ait:3306 ใน Docker)
- อย่าใช้เว็บพอร์ต 8081 (RCS ใช้อยู่แล้ว) ใช้ 8085
- อย่าลบโฟลเดอร์ RCS
- อย่าลบ /home/rcs-user/deploy   (มี mysql-ait และ Control อยู่)
- อย่าลบไฟล์ .env ถ้ายังไม่ได้สำรอง
- อย่า docker-compose up ที่ deploy/aitech-mysql ถ้าไม่มี docker-compose.yml
- อย่าเปลี่ยน DB_HOST ของ Control AMR / IOT (ใช้ 127.0.0.1:3307)
- อย่า docker-compose build บน Ubuntu เครื่องนี้
- อย่าวาง SQL ใน Terminal  ต้องรันใน DBeaver
- อย่าวาง PowerShell ติดกันจนเป็น Out-Nulldotnet / Out-NullCopy-Item

ถ้าเครื่องมีแค่คำสั่ง docker-compose (มีขีด) ให้ใช้แบบนั้น
ถ้าขึ้น compose is not a docker command ให้ใช้ sudo docker-compose

================================================
สรุปวิธีแก้ที่เจอบนเครื่องโรงงาน
================================================
1) เว็บอัปเดตแล้วยังเป็นตัวเก่า
   สาเหตุ  Docker ยังใช้ image เก่า หรือ Ubuntu ไม่มีเน็ตเลย npm ci ไม่ได้
   แก้     โหลด marco-api:local / marco-web:local จาก Windows ตาม F0 แล้ว

     cd /home/rcs-user
     sudo docker-compose down
     sudo docker load -i ~/Desktop/marco-api-web.tar
     sudo docker-compose up -d

   ตรวจ    เปิด http://127.0.0.1:8085 กด Ctrl+Shift+R
           หน้าล็อกอินต้องเป็น v2026.09.16
           ยังเป็น v0.2 = image เก่ายังอยู่

2) tar ขึ้น Cannot utime / Permission denied ที่ deploy/aitech-mysql
   สาเหตุ  ไฟล์เว็บไปทับโฟลเดอร์ MySQL จริง ซึ่งสิทธิ์เป็น root
   แก้     อย่า sudo tar  และข้ามโฟลเดอร์นั้น

     cd /home/rcs-user
     tar -xzf ~/Desktop/aitech-web.tar.gz --exclude='./deploy/aitech-mysql'

   ถูก     แตกเว็บได้ และ mysql-ait ยังรันที่พอร์ต 3307
   ผิด     ใช้ sudo tar ทั้งก้อน หรือ rm -rf deploy = อาจพัง MySQL

   หลังแตกต้องคืนของเดิม

     cp ~/Desktop/aitech-backup/web.env /home/rcs-user/.env
     rm -rf /home/rcs-user/backend/data
     cp -a ~/Desktop/aitech-backup/web-data /home/rcs-user/backend/data

3) อัปเดตเฉพาะเว็บ ต้อง stop อะไร
   ต้อง stop    เฉพาะเว็บที่ /home/rcs-user   = sudo docker-compose down
   ไม่ต้อง stop  control-amr / control-iot
   ห้าม stop    mysql-ait / rcs / MySQL 3306

4) จอ Ubuntu เด้งกลับหน้า login ทั้งที่เครื่องไม่รีบูต
   สาเหตุ  Control AMR เปิด gnome-terminal จาก systemd
   แก้

     grep AUTO_WINDOW_TERMINAL /home/rcs-user/deploy/control-amr/.env
     sudo systemctl stop control-amr
     echo "AUTO_WINDOW_TERMINAL=none" >> /home/rcs-user/deploy/control-amr/.env
     sudo systemctl restart control-amr

   ตรวจ    ต้องมี AUTO_WINDOW_TERMINAL=none แค่บรรทัดเดียว
           extra window รันเป็นโปรเซสพื้นหลัง ไม่เปิดหน้าต่างใหม่
           last -x ต้องไม่ขึ้น reboot ใหม่  ถ้า :1 ขาดช่วง = จอเด้ง ไม่ใช่เครื่องดับ

5) เว็บเปิดได้แต่ REST 500 หลังรีบูต / เพิ่ม RAM
   สาเหตุ  container api ต่อ MySQL ผ่าน host.docker.internal = 172.17.0.1 (docker0)
           หลังรีบูตหรือเปลี่ยนสเปก VM แล้ว docker0 เป็น DOWN / NO-CARRIER
           mysql-ait ยังรันที่ 3307 แต่ api ใน Docker ต่อไม่ถึงเลย timeout
   อาการ   หน้าเว็บ 8085 ขึ้น แต่ Settings / แผนที่ RCS เป็น REST 500
           log api ขึ้น MySQL bootstrap skipped: connect ETIMEDOUT
           mysql-ait ยัง Up และ ss ขึ้น 0.0.0.0:3307
           Control AMR ต่อ 127.0.0.1:3307 ได้ปกติ

   ตรวจก่อน

     grep DB_HOST /home/rcs-user/.env
     hostname -I
     sudo docker ps --filter name=mysql-ait
     sudo docker ps --filter name=api
     ss -lntp | grep 3307
     ip link show docker0
     sudo docker-compose -f /home/rcs-user/docker-compose.yml logs --tail 40 api

   ถูก      mysql-ait = Up, 3307 ฟังอยู่บนโฮสต์, log api ไม่มี ETIMEDOUT
            /api/settings ไม่เป็น 500
            .env เป็น mysql-ait + 3306 ก็ใช้ได้ ถ้า api อยู่ในเน็ตเดียวกับ mysql-ait
   ผิดปกติ  api ขึ้น ETIMEDOUT ทั้งที่ mysql-ait ยัง Up
            docker0 = DOWN หรือ NO-CARRIER
            DB_HOST ยังเป็น host.docker.internal ขณะที่ docker0 พัง

   ห้าม
     อย่า docker-compose up ที่ /home/rcs-user/deploy/aitech-mysql
           เครื่องโรงงานโฟลเดอร์นี้ไม่มี docker-compose.yml อยู่แล้ว
     อย่าแตะ MySQL RCS พอร์ต 3306
     อย่าเปลี่ยน DB_HOST ของ Control AMR / IOT  ให้เหลือ 127.0.0.1:3307
     อย่า docker stop mysql-ait / rcs

   แก้     เครื่องนี้ 3307 ฟังแค่ 127.0.0.1  api ใน Docker ต่อ IP เครื่องไม่ถึง
           ใช้ mysql-ait + 3306 แล้วต่อเน็ต  อย่าตั้ง DB_HOST เป็น 192.168.1.136

     grep DB_HOST /home/rcs-user/.env
     cp /home/rcs-user/.env ~/Desktop/aitech-backup/web.env
     sed -i 's/^DB_HOST=.*/DB_HOST=mysql-ait/' /home/rcs-user/.env
     sed -i 's/^DB_PORT=.*/DB_PORT=3306/' /home/rcs-user/.env
     grep -E "DB_HOST|DB_PORT" /home/rcs-user/.env
     cd /home/rcs-user
     sudo docker-compose up -d --force-recreate api
     sudo docker-compose logs --tail 40 api

   ถูก      .env เป็น DB_HOST=mysql-ait และ DB_PORT=3306
            log api ขึ้น MySQL connected ไม่ใช่ ETIMEDOUT
            เปิด Settings / แผนที่ RCS ไม่เป็น 500
   ผิดปกติ  ยัง ETIMEDOUT = ตรวจว่า 3307 ฟังที่ 0.0.0.0 ไม่ใช่แค่ 127.0.0.1
            ถ้า 3307 เป็น 127.0.0.1 อย่างเดียว container ต่อจากข้างนอกไม่ถึง
            อย่าไปเปิด RCS MySQL :3306 แทน
            force-recreate แล้วยัง host.docker.internal = แก้ .env ไม่ติด ดูว่าพิมพ์ DB_HOST ถูกบรรทัด

   ทางเลือกถ้ายังไม่ติด  ต่อ network ของ api เข้า mysql-ait โดยไม่แตะ RCS

     sudo docker inspect mysql-ait --format '{{json .NetworkSettings.Networks}}'
     sudo docker network connect <ชื่อเน็ตของ mysql-ait> $(sudo docker ps -qf name=api)

   แล้วตั้ง DB_HOST เป็นชื่อคอนเทนเนอร์ mysql-ait หรือ IP ในเน็ตนั้น
   จากนั้น force-recreate api อีกครั้ง
   อย่า connect เข้าเน็ตของ RCS

6) เว็บขึ้นแต่ REST 500 หลังอัปเดตหมวด A
   สาเหตุ  A4 สร้างคอนเทนเนอร์ api ใหม่ เน็ตที่ต่อ mysql-ait หาย
   อาการ   /api/settings/public และแผนที่ RCS เป็น 500
           chmod 600 ที่ A6 ไม่ใช่สาเหตุ
   แก้     ไปหัวข้อ A4b ในหมวด A
           ถ้า .env เป็น mysql-ait + 3306 ให้ network connect แล้ว restart api
           ถ้าเป็น host.docker.internal + 3307 ให้ไปข้อ 5

7) api = unhealthy ทั้งที่ MySQL connected
   สาเหตุ  ใน .env ตั้ง HOST/PORT ผิดปนกับพอร์ต MySQL
           log ขึ้น listening on http://127.0.0.1:3307  แทน 0.0.0.0:4000
   ตรวจ

     grep -E "^(HOST|PORT|DB_HOST|DB_PORT)=" /home/rcs-user/.env
     sudo docker-compose -f /home/rcs-user/docker-compose.yml logs --tail 20 api

   แก้     HOST และ PORT เป็นของตัว API ไม่ใช่ของ MySQL

     sed -i 's/^HOST=.*/HOST=0.0.0.0/' /home/rcs-user/.env
     sed -i 's/^PORT=.*/PORT=4000/' /home/rcs-user/.env
     grep -E "^(HOST|PORT|DB_HOST|DB_PORT)=" /home/rcs-user/.env
     cd /home/rcs-user
     sudo docker-compose up -d --force-recreate api

   ถูก      listening on http://0.0.0.0:4000
            MySQL connected (mysql-ait:3306/aitech_db)
            api = running (healthy)
   ผิดปกติ  ยัง listening ที่ 3307 = แก้ HOST/PORT ไม่ติด เปิด nano .env ตรวจเอง
            DB_HOST/DB_PORT อย่าเปลี่ยนเป็น 127.0.0.1:3307 ในไฟล์เว็บ

8) ชิป RCS มุมบนแดง แผนที่ไม่ขึ้น ทั้งที่ rcs / nginx ยัง Up
   สาเหตุ  Settings RCS URL เป็นค่าตัวอย่างหรือ 127.0.0.1
           api ใน Docker ต่อ 127.0.0.1 ไม่ถึง nginx บนโฮสต์
   ตรวจ    curl บนโฮสต์ได้ 401 ที่ :8081 และ 301 ที่ :4333/api = RCS ปกติ
   แก้     ในหน้า Settings ตั้ง RCS URL เป็น IP เซิร์ฟเวอร์

     http://192.168.1.136:4333/api
     หรือหลังเสียบสายโรงงาน  http://10.112.68.6:4333/api

   ถูก      ชิป RCS เขียว แผนที่ขึ้น
   ผิดปกติ  ยังแดง = Map ID ไม่ตรง หรือ token/name ใน Settings ไม่ถูก
            อย่า docker stop rcs / nginx

9) PowerShell ขึ้น Out-Nulldotnet หรือ Out-NullCopy-Item
   สาเหตุ  วางสคริปต์ติดกันหลายบรรทัด บรรทัด | Out-Null ติดกับคำสั่งถัดไป
   แก้     วางทั้งก้อนใหม่ในหน้าต่าง PowerShell ว่าง
           ชุด F2/F3 ใน README ใช้ $null = New-Item ... แล้ว ไม่ใช้ | Out-Null ต่อบรรทัดถัดไป
   ผิดปกติ  aitech-locked.tar.gz ขนาด 0 หรือเว็บขาด docker-compose.yml = ห้ามส่ง แพ็กใหม่

10) วาง SQL ใน Terminal Ubuntu
    สาเหตุ  คัดลอก CREATE TABLE จากคู่มือไปวางใน bash
    แก้     รัน SQL ใน DBeaver ที่ 127.0.0.1:3307 ฐาน aitech_db เท่านั้น
            หรือข้ามไปก่อน Control จะสร้างตารางอื่นเองหลังรันติด

11) เสียบสาย LAN โรงงานแล้วกังวลพอร์ตชนอุปกรณ์อื่น
    สาเหตุ  สับสนระหว่างพอร์ตบนเครื่องนี้ กับพอร์ตบนเครื่องอื่นใน LAN
    แก้     ไม่ต้องหยุด Marco/RCS ก่อนเสียบ
            ตรวจ IP ไม่ซ้ำด้วย hostname -I
            พอร์ต 8085/8081 บนคนละ IP ใช้พร้อมกันได้
            หลังเสียบลองเปิดเว็บจากคอมโรงงานที่ IP วงนั้น

อย่าลบ /home/rcs-user/deploy/aitech-mysql
อย่า docker-compose down ที่โฟลเดอร์ RCS

================================================
A) อัปเดตของที่มีอยู่แล้ว  (เครื่องโรงงานที่ติดตั้งแล้ว)
    เอาของเก่าออก แล้วลงตัวใหม่ โดยไม่แตะ RCS / MySQL
================================================

วางไฟล์ใหม่บน Desktop
  ~/Desktop/aitech-web.tar.gz
  ~/Desktop/aitech-locked.tar.gz
  ~/Desktop/marco-api-web.tar
  ~/Desktop/docker-compose.yml   (ชุดที่มี image: marco-*)

ตรวจก่อนว่าไฟล์มาครบ

  ls -lh ~/Desktop/aitech-web.tar.gz ~/Desktop/aitech-locked.tar.gz ~/Desktop/marco-api-web.tar

ถูก      เห็นไฟล์ประมาณ 5MB / 60MB / หลายสิบ MB
ผิดปกติ  No such file / ขนาด 0 = ยังไม่ได้คัดลอกไฟล์มา Desktop
         marco-api-web.tar หาย = ไป F0 ก่อน อย่า build บน Ubuntu

--------------------------------
A0) ดูว่าเว็บอยู่ที่ไหน
--------------------------------
ls /home/rcs-user/docker-compose.yml
ls /home/rcs-user/deploy/aitech-web/docker-compose.yml

ถูก      บรรทัดแรกขึ้น /home/rcs-user/docker-compose.yml
         บรรทัดสองขึ้น No such file  = ใช้หมวด A นี้ทั้งชุด
ผิดปกติ  No such file ทั้งสองที่ = หยุด อย่าลบอะไร
         ทั้งสองที่เจอไฟล์ = หยุด อย่า down ทั้งสองที่ในรอบเดียว

--------------------------------
A1) หยุดโปรแกรมเก่า
--------------------------------
หยุดเฉพาะเว็บ Marco ที่ /home/rcs-user ไม่ใช่ RCS

  cd /home/rcs-user
  sudo docker-compose down

ถูก      ขึ้น Stopping / Removing แล้วกลับมาพรอมต์
         ชื่อที่หยุดเป็น api, web ของ Marco ไม่ใช่ rcs / mysql-ait
ผิดปกติ  ขึ้น Can't find / No such file docker-compose.yml
         เห็นชื่อ rcs หรือ mysql-ait ถูกลบ = หยุดทันที ผิดโฟลเดอร์

หยุด Control AMR / IOT

  sudo systemctl stop control-amr control-iot

ถูก      ไม่มีข้อความแดง กลับมาพรอมต์เลย
ผิดปกติ  Unit control-amr.service not found = ยังไม่เคยลงเป็น service
         ถ้าเคยลงแล้วแล้วขึ้น failed ให้ดู status ก่อนไปต่อ

ตรวจว่าหยุดแล้ว

  sudo docker-compose -f /home/rcs-user/docker-compose.yml ps
  sudo systemctl status control-amr control-iot --no-pager
  sudo ss -tlnp | grep 8085
  sudo docker ps --format "table {{.Names}}\t{{.Ports}}" | grep -E "mysql-ait|3307|rcs|8081"

ถูก      ps ของเว็บว่าง หรือ Exit / ไม่มี Up
         status เป็น inactive (dead) หรือ stopped
         grep 8085 ไม่ขึ้นอะไร
         mysql-ait ยังรัน และยังเห็น 3307
         RCS ยังรัน และยังเห็น 8081 ได้
ผิดปกติ  เว็บยัง Up และ 0.0.0.0:8085
         status เป็น active (running) ทั้งที่เพิ่ง stop
         mysql-ait / 3307 หาย = ไปแตะ MySQL แล้ว อย่าไปต่อ
         8081 หาย = ไปแตะ RCS แล้ว อย่าไปต่อ

อย่า docker-compose down ที่โฟลเดอร์ RCS
อย่า docker stop mysql-ait

--------------------------------
A2) สำรองของสำคัญ  (ทำก่อนลบของเก่า)
--------------------------------
mkdir -p ~/Desktop/aitech-backup
cp -a /home/rcs-user/.env ~/Desktop/aitech-backup/web.env
cp -a /home/rcs-user/backend/data ~/Desktop/aitech-backup/web-data
cp -a /home/rcs-user/deploy/control-amr/.env ~/Desktop/aitech-backup/control-amr.env
cp -a /home/rcs-user/deploy/control-iot/.env ~/Desktop/aitech-backup/control-iot.env

ตรวจว่าไฟล์สำรองมีจริง

  ls -l ~/Desktop/aitech-backup

ถูก      เห็น web.env, web-data, control-amr.env, control-iot.env
         web.env ขนาดไม่เป็น 0
ผิดปกติ  No such file ของ .env = ยังไม่สำรองครบ อย่าลบของเก่า
         web.env ขนาด 0 = สำรองพลาด
         ไม่มี control-amr.env = หา Control ก่อน อย่าลบต่อ

--------------------------------
A3) เอาของเก่าออก  (ลบเฉพาะไฟล์เว็บ ไม่ลบบ้านทั้งโฟลเดอร์)
--------------------------------
ลบเฉพาะซอร์สเว็บที่ /home/rcs-user
ห้าม rm -rf /home/rcs-user
ห้าม rm -rf /home/rcs-user/deploy

  cd /home/rcs-user
  rm -rf frontend backend shared scripts node_modules
  rm -f docker-compose.yml package.json package-lock.json .env.example README-INSTALL.txt

ตรวจหลังลบเว็บ

  ls /home/rcs-user/docker-compose.yml
  ls /home/rcs-user/deploy
  sudo docker ps --format "table {{.Names}}\t{{.Ports}}" | grep -E "mysql-ait|3307"

ถูก      docker-compose.yml ขึ้น No such file
         ยังเห็นโฟลเดอร์ deploy และ aitech-mysql
         mysql-ait ยังรัน
ผิดปกติ  ls /home/rcs-user แล้วบ้านว่างทั้งโฟลเดอร์ = ลบผิดที่
         ไม่มี deploy หรือ mysql-ait หาย = หยุด

ลบ binary Control เก่า แต่จะใส่ตัวใหม่ในขั้นตอนถัดไป

  rm -rf /home/rcs-user/deploy/control-amr
  rm -rf /home/rcs-user/deploy/control-iot

ถูก      ls /home/rcs-user/deploy แล้วยังเห็น aitech-mysql
ผิดปกติ  โฟลเดอร์ deploy หายทั้งก้อน

อย่าลบ
  /home/rcs-user/deploy
  /home/rcs-user/deploy/aitech-mysql
  โฟลเดอร์ RCS
  ~/Desktop/aitech-backup
  ไฟล์ ~/Desktop/aitech-backup/web.env

--------------------------------
A4) ติดตั้งเว็บตัวใหม่ ที่เดิม /home/rcs-user
--------------------------------
cd /home/rcs-user
tar -xzf ~/Desktop/aitech-web.tar.gz --exclude='./deploy/aitech-mysql'

ถูก      ไม่มี error แล้ว ls เห็น docker-compose.yml, frontend, backend, deploy
         mysql-ait ยังรัน  sudo docker ps | grep mysql-ait
ผิดปกติ  No such file aitech-web.tar.gz
         gzip: not in gzip format = ไฟล์เสียหรือคัดลอกไม่ครบ
         Cannot utime / Permission denied ที่ deploy/aitech-mysql
           = ไปทับ MySQL แล้ว อย่า sudo tar
           ใช้ --exclude='./deploy/aitech-mysql' แล้วแตกซ้ำ
         อย่า rm -rf /home/rcs-user/deploy

คืนไฟล์รหัสและข้อมูลเดิม อย่าสร้าง .env ใหม่ถ้าสำรองไว้แล้ว

  cp ~/Desktop/aitech-backup/web.env /home/rcs-user/.env
  rm -rf /home/rcs-user/backend/data
  cp -a ~/Desktop/aitech-backup/web-data /home/rcs-user/backend/data

ถูก      ls -l .env ขนาดไม่เป็น 0
         ls backend/data เห็นไฟล์เดิม เช่น devices.json / tasks.json
ผิดปกติ  No such file web.env = อย่า up ต่อ จะได้รหัสใหม่แล้วเข้าบัญชีเดิมไม่ได้

ตรวจพอร์ตและรหัส

  grep -n "8085:80\|8081:80" docker-compose.yml
  grep -E "DB_HOST|DB_PORT|DB_NAME" .env

ถูก      เห็น 8085:80 ไม่ใช่ 8081
         DB_NAME=aitech_db
         คู่ DB ของเว็บถูกได้ 2 แบบ  อย่าปนกัน
           DB_HOST=mysql-ait            และ DB_PORT=3306
             = api คุยตรงกับคอนเทนเนอร์ mysql-ait  (เครื่องโรงงานใช้อยู่ตอนนี้)
           DB_HOST=host.docker.internal และ DB_PORT=3307
             = api ออกทางโฮสต์พอร์ต 3307
         3306 คู่กับ mysql-ait ไม่ใช่พอร์ต RCS
ผิดปกติ  เห็น 8081:80 = ชน RCS
         DB_HOST=localhost
         DB_PORT=3306 แต่ DB_HOST ไม่ใช่ mysql-ait = ชน MySQL RCS ห้ามใช้
         DB_HOST=mysql-ait แต่ DB_PORT=3307 = ผิดชั้น  ในคอนเทนเนอร์ใช้ 3306

เครื่องนี้ไม่มีเน็ต อย่า build บน Ubuntu  โหลด image จาก Windows ตาม F0 แล้ว

  sudo docker images --format "{{.Repository}}:{{.Tag}}" | grep -E "marco-api:local|marco-web:local"
  grep -n "image: marco" docker-compose.yml
  sudo docker-compose up -d
  sudo docker-compose ps

ถูก      api = running (healthy) หรือ healthy หลังรอประมาณ 30 วินาที
         web = running และ 0.0.0.0:8085->80/tcp
ผิดปกติ  api = Restarting / unhealthy นานเกิน 1 นาที
         Bind for 0.0.0.0:8085 failed = พอร์ตยังถูกใช้อยู่
         ขึ้น 8081 = แก้ compose ก่อน
         Cannot connect to the Docker daemon = Docker ยังไม่ขึ้น

เปิดเบราว์เซอร์  http://127.0.0.1:8085
กด Ctrl+Shift+R เพื่อไม่ใช้แคช
หน้าล็อกอินมุมล่างต้องเห็น v2026.09.16
เข้าด้วยบัญชีเดิมได้ = เว็บอัปเดตแล้ว

ถูก      เห็น v2026.09.16 แล้วเข้าบัญชีเดิมได้
         เปิด Settings ไม่เป็น 500
ผิดปกติ  ยังเป็น v0.2 หรือไม่มีวันที่ = ยังเป็น image เก่า ให้ build --no-cache อีกครั้ง
         หน้าว่าง / Connection refused = เว็บยังไม่ขึ้น
         เข้าบัญชีเดิมไม่ได้ = .env หรือ backend/data คืนไม่ครบ
         หน้าเว็บขึ้นแต่ /api/settings หรือแผนที่ RCS เป็น 500
           = ยังไม่ไป A5 / A6  ไปหัวข้อ A4b ด้านล่าง
           chmod 600 ไม่ใช่สาเหตุ

--------------------------------
A4b) เว็บขึ้นแต่ REST 500 หลัง up ใหม่
--------------------------------
เกิดหลัง A4 เพราะ docker-compose สร้างคอนเทนเนอร์ api ใหม่
เน็ตที่เคยต่อกับ mysql-ait หาย
chmod 600 ที่ A6 ไม่ได้ทำให้ 500 และไม่ได้แก้ 500

ตรวจ

  grep -E "DB_HOST|DB_PORT" /home/rcs-user/.env
  sudo docker-compose -f /home/rcs-user/docker-compose.yml logs --tail 40 api

แบบที่ 1  .env เป็น mysql-ait และ 3306
  ต้องต่อ api กลับเข้าเน็ตเดียวกับ mysql-ait

  sudo docker inspect mysql-ait --format '{{range $k,$v := .NetworkSettings.Networks}}{{println $k}}{{end}}'
  sudo docker inspect $(sudo docker ps -qf name=api) --format '{{range $k,$v := .NetworkSettings.Networks}}{{println $k}}{{end}}'

ถ้า api ยังไม่มีชื่อเน็ตเดียวกับ mysql-ait

  NET=$(sudo docker inspect mysql-ait --format '{{range $k,$v := .NetworkSettings.Networks}}{{println $k}}{{end}}' | head -n1)
  API=$(sudo docker ps -qf name=api)
  echo "$NET $API"
  sudo docker network connect "$NET" "$API"
  cd /home/rcs-user
  sudo docker-compose restart api
  sudo docker-compose logs --tail 40 api

แบบที่ 2  .env เป็น host.docker.internal และ 3307  แล้วยัง ETIMEDOUT
  ไปข้อ 5 ในหมวดแก้ที่เจอแล้ว
  ตั้ง DB_HOST เป็น IP เครื่องจาก hostname -I แล้ว force-recreate api
  อย่าเปลี่ยน Control AMR

ถูก      log api ขึ้น MySQL connected ไม่ใช่ ETIMEDOUT
         รีเฟรช 8085 แล้ว Settings / แผนที่ไม่เป็น 500
ผิดปกติ  network connect ขึ้น already exists = ต่อแล้ว ดู log ต่อ
         ชื่อเน็ตเป็นของ RCS = หยุด อย่า connect
         อย่า docker stop mysql-ait / rcs

--------------------------------
A5) ติดตั้ง Control AMR / IOT ตัวใหม่
--------------------------------
cd /home/rcs-user/deploy
tar -xzf ~/Desktop/aitech-locked.tar.gz

ถูก      ls เห็น control-amr/ControlAmr และ control-iot/ControlIot
ผิดปกติ  No such file aitech-locked.tar.gz
         ไม่มีไฟล์ ControlAmr = แตกผิดที่

คืนไฟล์รหัสเดิม

  cp ~/Desktop/aitech-backup/control-amr.env /home/rcs-user/deploy/control-amr/.env
  cp ~/Desktop/aitech-backup/control-iot.env /home/rcs-user/deploy/control-iot/.env

ถูก      ls -l control-amr/.env control-iot/.env ขนาดไม่เป็น 0
ผิดปกติ  No such file = อย่า start ถ้าไม่มีรหัสเดิม

chmod 700 /home/rcs-user/deploy/control-amr /home/rcs-user/deploy/control-iot
chmod 700 /home/rcs-user/deploy/control-amr/ControlAmr
chmod 700 /home/rcs-user/deploy/control-iot/ControlIot
chmod 600 /home/rcs-user/deploy/control-amr/.env
chmod 600 /home/rcs-user/deploy/control-iot/.env

.env ทั้งสองตัวต้องเป็น
  DB_HOST=127.0.0.1
  DB_PORT=3307
  DB_NAME=aitech_db
  HEARTBEAT_BASE_URL=http://127.0.0.1:8085

ตรวจ

  grep -E "DB_HOST|DB_PORT|DB_NAME|HEARTBEAT_BASE_URL" /home/rcs-user/deploy/control-amr/.env
  grep -E "DB_HOST|DB_PORT|DB_NAME|HEARTBEAT_BASE_URL" /home/rcs-user/deploy/control-iot/.env

ถูก      DB_PORT=3307 และ HEARTBEAT ชี้ :8085
ผิดปกติ  DB_PORT=3306 หรือ HEARTBEAT ชี้ :4000 / :8081

sudo cp /home/rcs-user/deploy/control-amr/control-amr.service /etc/systemd/system/
sudo cp /home/rcs-user/deploy/control-iot/control-iot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now control-amr control-iot
sudo systemctl status control-amr --no-pager -l
sudo systemctl status control-iot --no-pager -l

ถูก      Active: active (running)
         enabled ให้ขึ้นเองตอนบูต
ผิดปกติ  Active: failed
         status=203/EXEC = หาไฟล์ ControlAmr ไม่เจอ หรือยังไม่มีสิทธิ์รัน
         Connection refused / Access denied ใน log = ต่อ DB ไม่ได้

ดู log
  sudo journalctl -u control-amr -f
  sudo journalctl -u control-iot -f
ออกจากดู log = Ctrl+C (ไม่ปิดโปรแกรม)

ถูก      เห็น Database connected หรือ DB Host : 127.0.0.1:3307
ผิดปกติ  วน failed ซ้ำทุก 3 วินาที
         ต่อพอร์ต 3306 หรือ RCS MySQL

--------------------------------
A6) ล็อกไฟล์รหัสหลังอัปเดต
--------------------------------
ทำเมื่อเว็บ 8085 ใช้ได้ และ Settings ไม่เป็น 500 แล้วเท่านั้น
chmod 600 ไม่ได้แก้ 500 และไม่ได้ทำให้ 500
ถ้ายัง 500 ให้ไปหัวข้อ A4b อย่าลบซอร์ส

chmod 600 /home/rcs-user/.env
chmod 600 /home/rcs-user/deploy/control-amr/.env
chmod 600 /home/rcs-user/deploy/control-iot/.env

ลบซอร์สเว็บที่เหลือเมื่อเว็บ 8085 ใช้ได้แล้ว (image ใน Docker ทำงานเอง)
  cd /home/rcs-user
  sudo docker-compose ps
  rm -rf frontend backend/src shared scripts node_modules

ถูก      docker-compose ps ยัง running หลังลบซอร์ส
         รีเฟรชเบราว์เซอร์ 8085 ยังเข้าได้
ผิดปกติ  ลบแล้วยังไม่ได้ up เว็บ = อย่าลบซอร์ส

เก็บไว้แค่
  docker-compose.yml
  .env
  backend/data
  deploy/Dockerfile.api
  deploy/Dockerfile.web
  deploy/nginx.conf

ลบไฟล์แพ็กบน Desktop เมื่อใช้ได้แล้ว
  rm -f ~/Desktop/aitech-web.tar.gz ~/Desktop/aitech-locked.tar.gz

อย่าลบโฟลเดอร์สำรองจนกว่าจะใช้งานครบ 1-2 วัน
  ~/Desktop/aitech-backup

================================================
B) ติดตั้งครั้งแรก  (เครื่องใหม่ที่ยังไม่มี Marco)
================================================

อย่าใช้หมวดนี้ถ้าเครื่องโรงงานมีเว็บ 8085 อยู่แล้ว ให้ใช้หมวด A

ตรวจก่อนว่ายังไม่ติดตั้ง

  ls /home/rcs-user/docker-compose.yml
  sudo systemctl status control-amr --no-pager

ถูกสำหรับหมวด B   docker-compose.yml ขึ้น No such file
                  control-amr เป็น not found หรือ inactive
ผิดปกติสำหรับ B    เจอ docker-compose.yml หรือ service running = นี่คือเครื่องเก่า ไปหมวด A

--------------------------------
B1) เว็บ  (ไฟล์ aitech-web.tar.gz)
--------------------------------
เครื่องใหม่แนะนำแตกที่ /home/rcs-user ให้เหมือนเครื่องโรงงาน

  ls -lh ~/Desktop/aitech-web.tar.gz

ถูก      เห็นไฟล์ประมาณ 5MB
ผิดปกติ  No such file / ขนาด 0

cd /home/rcs-user
tar -xzf ~/Desktop/aitech-web.tar.gz --exclude='./deploy/aitech-mysql'

ถูก      เห็น docker-compose.yml, frontend, backend, deploy
         ถ้ามี mysql-ait อยู่แล้ว ต้องยังรันอยู่
ผิดปกติ  gzip: not in gzip format = ไฟล์เสีย
         Permission denied ที่ deploy/aitech-mysql = ใช้ --exclude ตามด้านบน อย่า sudo tar

cp deploy/env.example .env
nano .env

ใน .env ของเว็บบนเครื่องนี้ใช้แบบนี้เท่านั้น
  HOST/PORT = ที่ API ฟังใน Docker
  DB_* = ต่อ mysql-ait  อย่าปนกับ HOST/PORT
    HOST=0.0.0.0
    PORT=4000
    DB_HOST=mysql-ait
    DB_PORT=3306
    DB_USER=aitech
    DB_PASSWORD=123456
    DB_NAME=aitech_db
    JWT_SECRET=ใส่ข้อความสุ่มยาว
เซฟ Ctrl+O Enter  ออก Ctrl+X

docker-compose ชุดใหม่ต่อเน็ต aitech-mysql_default ให้แล้ว
Control AMR / IOT ยังใช้ 127.0.0.1:3307 อย่าเปลี่ยนเป็น mysql-ait

ตรวจ
  grep -E "^(HOST|PORT|DB_HOST|DB_PORT|DB_NAME|JWT_SECRET)=" .env
  grep -n "8085:80\|8081:80" docker-compose.yml

ถูก      HOST=0.0.0.0 PORT=4000
         DB_HOST=mysql-ait DB_PORT=3306 DB_NAME=aitech_db
         JWT_SECRET ไม่ใช่ change-me
         เห็น 8085:80
ผิดปกติ  HOST=127.0.0.1 หรือ PORT=3307 = api จะ unhealthy ไปข้อ 7
         JWT_SECRET ยังเป็นค่าตัวอย่าง
         8081:80
         DB_HOST=localhost หรือ host.docker.internal
         DB_PORT=3306 แต่ DB_HOST ไม่ใช่ mysql-ait = ชน MySQL RCS

เครื่องนี้ไม่มีเน็ต อย่า docker-compose build  จะค้างที่ npm ci
ตรวจว่ามี image ที่ build บน Windows แล้ว

  sudo docker images --format "{{.Repository}}:{{.Tag}}" | grep -E "marco-api:local|marco-web:local|mysql:8.0"

ถูก      เห็น marco-api:local และ marco-web:local
ผิดปกติ  ไม่มี marco-api หรือ marco-web = ไป F0 โหลด marco-api-web.tar อย่า build
         ขึ้น npm error Exit handler never called = ไม่มีเน็ตตอน npm ci ใช้ image จาก Windows

ตรวจว่า compose ชี้ชื่อ image แล้ว

  grep -n "image: marco" docker-compose.yml

ถูก      เห็น marco-api:local และ marco-web:local
ผิดปกติ  ไม่มีบรรทัด image = คัดลอก docker-compose.yml ชุดใหม่จาก Windows แล้วค่อย up

sudo docker-compose up -d
sudo docker-compose ps

ถูก      api = running (healthy)
         web = running และ 0.0.0.0:8085->80/tcp
ผิดปกติ  unhealthy / Restarting นานเกิน 1 นาที
         Bind for 0.0.0.0:8085 failed
         ต่อ DB ไม่ได้ที่ localhost หรือ RCS :3306
         mysql-ait + 3306 แล้วต่อไม่ได้ = api ยังไม่ได้อยู่เน็ตเดียวกับ mysql-ait

เปิดเบราว์เซอร์  http://127.0.0.1:8085
กด Ctrl+Shift+R
หน้าล็อกอินต้องเห็น v2026.09.16
เข้า admin / aitech
Settings ใส่ RCS URL เป็น IP เซิร์ฟเวอร์  อย่าใช้ 127.0.0.1
  ตัวอย่าง  http://192.168.1.136:4333/api
  หลังเสียบสายโรงงานอาจใช้  http://10.112.68.6:4333/api
ขึ้นแผนที่ = เว็บใช้ได้

ถูก      เข้าได้ เห็นหน้า Settings / แผนที่  ชิป RCS เขียว
ผิดปกติ  Connection refused = เว็บยังไม่ขึ้น
         เข้า admin ไม่ได้ = API unhealthy
         ชิป RCS แดง แผนที่ว่าง = RCS URL ยังเป็น 127.0.0.1 หรือ IP ตัวอย่าง ไปข้อ 8

--------------------------------
B2) Control AMR / IOT  (ไฟล์ aitech-locked.tar.gz)
    ใช้ชุดนี้ ไม่ใช้ aitech-control.tar.gz และไม่ใช้ dotnet run
--------------------------------
  ls -lh ~/Desktop/aitech-locked.tar.gz

ถูก      เห็นไฟล์ประมาณ 60MB
ผิดปกติ  No such file / ขนาด 0

mkdir -p /home/rcs-user/deploy
cd /home/rcs-user/deploy
tar -xzf ~/Desktop/aitech-locked.tar.gz

ถูก      เห็น control-amr/ControlAmr และ control-iot/ControlIot
ผิดปกติ  ไม่มีไฟล์ ControlAmr = แตกผิดที่

cd /home/rcs-user/deploy/control-amr
cp env.ubuntu.example .env
chmod 700 ControlAmr
chmod 600 .env

cd /home/rcs-user/deploy/control-iot
cp env.ubuntu.example .env
chmod 700 ControlIot
chmod 600 .env

.env ทั้งสองตัวต้องเป็น
  DB_HOST=127.0.0.1
  DB_PORT=3307
  DB_NAME=aitech_db
  HEARTBEAT_BASE_URL=http://127.0.0.1:8085

ตรวจ
  grep -E "DB_HOST|DB_PORT|HEARTBEAT_BASE_URL" /home/rcs-user/deploy/control-amr/.env

ถูก      127.0.0.1 และ 3307 และ :8085
ผิดปกติ  3306 หรือ HEARTBEAT ชี้ :4000

เปิด DBeaver ที่ 127.0.0.1:3307 ฐาน aitech_db รัน SQL นี้ครั้งเดียว
ถ้าเครื่องยังไม่มี DBeaver ให้ทำตาม README-DBEAVER.txt ก่อน อย่าต่อพอร์ต 3306 ของ RCS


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

ถูก      Query OK หรือ table exists
ผิดปกติ  Can't connect ที่ 3306 = ต่อผิด MySQL RCS
         Access denied = รหัส DB ไม่ตรง

sudo cp /home/rcs-user/deploy/control-amr/control-amr.service /etc/systemd/system/
sudo cp /home/rcs-user/deploy/control-iot/control-iot.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now control-amr control-iot
sudo systemctl status control-amr --no-pager -l
sudo systemctl status control-iot --no-pager -l

ถูก      Active: active (running)
ผิดปกติ  failed / 203/EXEC = ไฟล์ binary ไม่มีสิทธิ์รัน
         Access denied ใน log = ต่อ DB ไม่ได้

ตาราง con_* ที่เหลือโปรแกรมสร้างเองหลังรันติด

ดู log
  sudo journalctl -u control-amr -f
  sudo journalctl -u control-iot -f
ออกจากดู log = Ctrl+C (ไม่ปิดโปรแกรม)

ถูก      Database connected และไม่วน error
ผิดปกติ  วน Restart ทุก 3 วินาที

--------------------------------
B3) ล็อกไฟล์รหัส
--------------------------------
chmod 600 /home/rcs-user/.env
chmod 600 /home/rcs-user/deploy/control-amr/.env
chmod 600 /home/rcs-user/deploy/control-iot/.env

ถูก      ls -l ขึ้น -rw------- ของไฟล์ .env
ผิดปกติ  ขึ้น -rw-rw-rw- หรือ 666 = ยังล็อกไม่ติด

================================================
C) คำสั่งใช้ประจำ  (เครื่องนี้เว็บอยู่ที่ /home/rcs-user)
================================================
ใช้หมวดนี้หลังติดตั้งแล้ว ไม่ใช่ตอนลงครั้งแรก
ออกจากดู log ทุกคำสั่งที่ลงท้ายด้วย -f = Ctrl+C (ไม่ปิดโปรแกรม)

--------------------------------
C1) ดูภาพรวมว่าระบบปกติไหม
--------------------------------
  sudo docker-compose -f /home/rcs-user/docker-compose.yml ps
  sudo systemctl status control-amr control-iot --no-pager
  sudo ss -tlnp | grep -E "8085|3307|8081"
  sudo docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"

ถูก      เว็บ api/web = running และ 8085
         Control = active (running)
         เห็น 8085, 3307, 8081 พร้อมกัน
         mysql-ait ยัง Up
ผิดปกติ  No such file docker-compose.yml = path ผิด อย่า down ที่อื่น
         8085 หายแต่ 8081 ยังอยู่ = เว็บ Marco ดับ RCS ยังปกติ
         3307 หาย = mysql-ait ดับ อย่าไปยุ่ง RCS
         8081 หาย = RCS ดับ อย่า docker-compose down ซ้ำ

--------------------------------
C2) เว็บ Marco
--------------------------------
ดูสถานะ
  sudo docker-compose -f /home/rcs-user/docker-compose.yml ps

ถูก      api running (healthy), web running, 0.0.0.0:8085->80/tcp
ผิดปกติ  Exit / Restarting / unhealthy
         ไม่มีแถวอะไรเลย = เว็บถูก down ไว้ ใช้คำสั่งเปิดใหม่

เปิด / เปิดใหม่หลังรีบูต
  sudo docker-compose -f /home/rcs-user/docker-compose.yml up -d

ถูก      Creating / Started / already running แล้ว ps ขึ้น running
ผิดปกติ  Bind for 0.0.0.0:8085 failed = พอร์ตถูกใช้อยู่
         Cannot connect to the Docker daemon = Docker ยังไม่ขึ้น

หยุดเฉพาะเว็บ Marco
  sudo docker-compose -f /home/rcs-user/docker-compose.yml down

ถูก      Stopping api / web แล้ว mysql-ait กับ RCS ยังอยู่
ผิดปกติ  เห็นชื่อ rcs หรือ mysql-ait ถูกลบ = ผิดโฟลเดอร์ หยุดทันที

รีสตาร์ทเว็บโดยไม่ลบ container
  sudo docker-compose -f /home/rcs-user/docker-compose.yml restart

ถูก      Restarting แล้ว ps กลับมา running ที่ 8085
ผิดปกติ  unhealthy ยาวเกิน 1 นาที = ดู log ต่อ

ดู log เว็บ
  sudo docker-compose -f /home/rcs-user/docker-compose.yml logs --tail=80 api
  sudo docker-compose -f /home/rcs-user/docker-compose.yml logs -f api

ถูก      MySQL connected / listening / ไม่วน error
ผิดปกติ  ECONNREFUSED, 3306, localhost, Access denied = ต่อ DB ผิด
         วน Restarting = API ยังขึ้นไม่ติด

build ใหม่หลังแก้ไฟล์ (ไม่ใช้ตอนใช้งานปกติ)
  sudo docker-compose -f /home/rcs-user/docker-compose.yml up -d --build

ถูก      Built / Started แล้วหน้าเว็บ 8085 ใช้ได้
ผิดปกติ  build error = อย่า down RCS แก้ที่โฟลเดอร์ /home/rcs-user เท่านั้น

--------------------------------
C3) Control AMR / Control IOT
--------------------------------
ดูสถานะ
  sudo systemctl status control-amr control-iot --no-pager

ถูก      Active: active (running) ทั้งคู่
         enabled ถ้าต้องการให้ขึ้นเองตอนเปิดเครื่อง
ผิดปกติ  inactive (dead) = ถูกหยุดไว้ ใช้ start
         failed / 203/EXEC = ไฟล์ ControlAmr หาไม่เจอหรือยัง chmod ไม่ครบ
         not found = ยังไม่ได้ลง service

เปิด
  sudo systemctl start control-amr control-iot

ถูก      ไม่มีข้อความแดง แล้ว status เป็น running
ผิดปกติ  failed ทันที = ดู log ด้านล่าง

หยุด
  sudo systemctl stop control-amr control-iot

ถูก      status เป็น inactive (dead)
ผิดปกติ  ยัง active (running) = stop ไม่ติด ดูว่ามีคนรันซ้ำอยู่ไหม

รีสตาร์ท
  sudo systemctl restart control-amr control-iot

ถูก      กลับมา active (running) ในไม่กี่วินาที
ผิดปกติ  วน activating / failed = ต่อ DB หรือไฟล์ .env มีปัญหา

ให้ขึ้นเองตอนเปิดเครื่อง / ยกเลิก
  sudo systemctl enable control-amr control-iot
  sudo systemctl disable control-amr control-iot

ถูก      enable ขึ้น Created symlink หรือ already enabled
ผิดปกติ  enable แล้วรีบูตแล้วยัง inactive = ดู status และ log

ดู log
  sudo journalctl -u control-amr -n 80 --no-pager
  sudo journalctl -u control-iot -n 80 --no-pager
  sudo journalctl -u control-amr -f
  sudo journalctl -u control-iot -f

ถูก      Database connected หรือ DB Host : 127.0.0.1:3307
ผิดปกติ  Access denied / 3306 = ต่อผิด MySQL
         Connection refused :8085 = เว็บยังไม่ขึ้น เปิดเว็บก่อน
         วน Restart ทุก 3 วินาที = service ล้มซ้ำ

--------------------------------
C4) เช็คพอร์ตและ MySQL ของระบบเรา
--------------------------------
  sudo ss -tlnp | grep 8085
  sudo ss -tlnp | grep 3307
  sudo docker ps --format "table {{.Names}}\t{{.Ports}}" | grep -E "mysql-ait|3307"

ถูก      0.0.0.0:8085 = เว็บฟังอยู่ เครื่องอื่นเข้าได้ถ้าไฟร์วอลล์เปิด
         3307 และ mysql-ait ยัง Up
ผิดปกติ  8085 ไม่ขึ้น = เว็บดับ ใช้ C2 เปิดใหม่
         127.0.0.1:8085 = เข้าได้แค่เครื่องนี้
         3307 ไม่ขึ้น = mysql-ait ดับ อย่าไป start RCS MySQL :3306
         อย่า docker start/stop ชื่อ mysql หรือ rcs

--------------------------------
C5) หลังเปิดเครื่องใหม่ (reboot)
--------------------------------
  sudo docker ps
  sudo docker-compose -f /home/rcs-user/docker-compose.yml up -d
  sudo systemctl start control-amr control-iot
  sudo docker-compose -f /home/rcs-user/docker-compose.yml ps
  sudo systemctl status control-amr control-iot --no-pager

ถูก      เว็บ 8085 running, Control running, mysql-ait ยังอยู่
         เปิด Settings / แผนที่ RCS ไม่เป็น 500
ผิดปกติ  Docker daemon ยังไม่ขึ้น = รอสักครู่แล้ว up -d อีกครั้ง
         Control failed เพราะเว็บยังไม่ขึ้น = เปิดเว็บก่อน แล้ว restart Control
         เว็บขึ้นแต่ Settings / แผนที่เป็น 500 = ไปข้อ 5 ในหมวดแก้ที่เจอแล้ว
         log api มี ETIMEDOUT = mysql-ait ยังอยู่ แต่ api ต่อผ่าน docker0 ไม่ได้
         อย่า docker-compose up ที่ aitech-mysql ถ้าไม่มีไฟล์ yml
         อย่าเปลี่ยน DB_HOST ของ Control AMR  ให้ api เท่านั้นที่ชี้ IP เครื่อง

--------------------------------
C6) เปิดดูเว็บ
--------------------------------
บนเครื่องนี้
  http://127.0.0.1:8085

ดู IP แล้วให้เครื่องอื่นเข้า
  hostname -I

ถูก      หน้าล็อกอินขึ้น
         IP เป็น 192.168.x.x แล้วเปิด http://<IP>:8085 ได้
ผิดปกติ  Connection refused = เว็บยังไม่ running
         เปิด :8081 = นั่น RCS ไม่ใช่ Marco
         เปิด :4000 = พอร์ตใน Docker อย่าใช้จากภายนอก

--------------------------------
C7) เครื่อง Ubuntu รีเซ็ตเองบ่อย
--------------------------------
แยกก่อนว่า "รีเซ็ต" คืออะไร

1) รีบูตทั้งเครื่อง (หน้าจอดับ แล้วขึ้นโลโก้ Ubuntu)

  last -x | head -30
  who -b
  journalctl -b -1 -p err --no-pager | tail -80

ถูก      ถ้ามี reboot / shutdown ตามเวลาที่กดปุ่ม = คนปิดเอง
ผิดปกติ  crash / Watchdog / Out of memory / Failed to start GNOME
         linux-image แล้ว reboot เอง = อัปเดตเคอร์เนล
         Out of memory = โปรแกรมกินแรมจนเครื่องล้ม

ดูว่า Control ล้มวน

  sudo journalctl -u control-amr --since "2 hours ago" --no-pager | tail -100
  grep -E "gnome-terminal|Open extra console|exited immediately" /home/rcs-user/deploy/control-amr/logs/* | tail -50

ผิดปกติ  Open extra console ซ้ำถี่มาก = เปิดหน้าต่างซ้ำจนเครื่องสะดุด
         gnome-terminal โผล่แล้วหาย = service พยายามเปิด GUI ทั้งที่ไม่มีจอ

แก้ชั่วคราวทันที  (ไม่ต้องลงไฟล์ใหม่)

  sudo systemctl stop control-amr
  echo "AUTO_WINDOW_TERMINAL=none" >> /home/rcs-user/deploy/control-amr/.env
  sudo systemctl start control-amr
  sudo systemctl status control-amr --no-pager

ถูก      Control running และไม่เปิดหน้าต่างเทอร์มินัลใหม่
         extra window ยังทำงานในพื้นหลัง ดูได้จาก logs/

2) จอเด้งกลับหน้า login แต่เครื่องไม่ดับ

  journalctl -b -u gdm --no-pager | tail -50

ผิดปกติ  gnome-shell dumped core / display-manager restart
         มักมาจาก Control AMR สั่ง gnome-terminal จาก systemd
         ใช้คำสั่งแก้ชั่วคราวด้านบน

3) เว็บ 8085 หายแล้วกลับมา แต่เครื่องไม่รีบูต

  sudo docker-compose -f /home/rcs-user/docker-compose.yml ps
  sudo docker-compose -f /home/rcs-user/docker-compose.yml logs --tail=50 api

นี่คือ container รีสตาร์ท ไม่ใช่ Ubuntu รีเซ็ต

อย่าทำ
- อย่า reboot ซ้ำเองตอนไล่ปัญหา
- อย่า docker-compose down ที่โฟลเดอร์ RCS
- อย่าใส่ DISPLAY=:0 ใน control-amr.service

================================================
D) เทถังขยะได้หลังใช้ได้แล้ว
================================================
ไฟล์บน Desktop / ถังขยะ
  aitech-web.tar.gz        = ซอร์สเว็บ เทได้
  aitech-control.tar.gz    = ซอร์ส .NET เทได้
  aitech-locked.tar.gz     = สำรอง binary เก็บไว้ก็ได้

อย่าลบ
  docker-compose.yml
  ไฟล์ .env
  ControlAmr / ControlIot
  โฟลเดอร์ RCS และ /home/rcs-user/deploy/aitech-mysql
  ~/Desktop/aitech-backup จนกว่าจะชัวร์ว่าตัวใหม่ใช้ได้

================================================
E) ให้เครื่องอื่นเข้าเว็บ (เปิด TCP 8085)
================================================
บนเครื่อง Ubuntu ดู IP

  hostname -I

ถูก      เห็น IP วง LAN เช่น 192.168.x.x
ผิดปกติ  ขึ้นแต่ 127.0.0.1 = ยังไม่ต่อเน็ตโรงงาน

เปิดไฟร์วอลล์บนเครื่องนี้ (ufw)

  sudo ufw status
  sudo ufw allow 8085/tcp
  sudo ufw reload
  sudo ufw status

ถูก      เห็น 8085/tcp ALLOW
ผิดปกติ  ufw inactive = ไฟร์วอลล์อาจอยู่ที่สวิตช์/แผนก ไม่ใช่ error ของเว็บ
         ALLOW แล้วเครื่องอื่นยังเข้าไม่ได้ = ส่งให้ IT เปิด inbound TCP 8085

จากคอมพิวเตอร์เครื่องอื่นเปิดเบราว์เซอร์

  http://<IP-Ubuntu>:8085

ตัวอย่าง  http://192.168.1.50:8085

ถูก      ขึ้นหน้าล็อกอินเหมือนบนเครื่องนี้
ผิดปกติ  เปิด http://...:8081 = นั่น RCS ไม่ใช่เว็บ Marco

อย่าเปิดพอร์ตเหล่านี้
  8081 8082   ของ RCS
  3306        MySQL RCS
  3307        MySQL ระบบเรา ใช้ในเครื่องเท่านั้น
  4000        API ใน Docker เท่านั้น

ตรวจบน Ubuntu ว่าเว็บฟัง 8085 อยู่

  sudo ss -tlnp | grep 8085

ถูก      0.0.0.0:8085
ผิดปกติ  ไม่ขึ้นอะไร = เว็บยังไม่ขึ้น
         ขึ้นแต่ 127.0.0.1:8085 = เครื่องอื่นเข้าไม่ได้

อุปกรณ์ IO ตั้ง IP/gateway ที่ตัวเครื่อง ไม่ได้ตั้งในหน้าเว็บ
เว็บ IoT ใส่แค่ id, IP, port, slave_id

================================================
F) ทำไฟล์ .gz หลังแก้โค้ด  (เครื่อง Windows ที่พัฒนา)
    ทำก่อนคัดลอกไป Ubuntu แล้วใช้หมวด B (ใหม่) หรือ A (อัปเดต)
================================================
ทำบนเครื่องนี้ ไม่ใช่บน Ubuntu โรงงาน

แก้เว็บอย่างเดียว          = ทำ F1 แล้ว F2  (ได้ aitech-web.tar.gz)
แก้ Control AMR / IOT     = ทำ F3           (ได้ aitech-locked.tar.gz)
แก้ทั้งเว็บและ Control    = ทำ F1 + F2 + F3
เสร็จแล้วตรวจที่ F4 แล้วคัดลอกตาม F5 ไปใช้หมวด B (เครื่องใหม่) หรือ A (อัปเดต)

เครื่อง Ubuntu นี้ไม่มีเน็ต ก่อนหมวด B ต้องมี image ใน Docker บน Ubuntu
  mysql:8.0             มีแล้ว
  node:22-alpine        ใช้ตอน build บน Windows
  nginx:1.27-alpine     ใช้ตอน build บน Windows
  marco-api:local       ต้องโหลดจาก Windows  อย่า build บน Ubuntu
  marco-web:local       ต้องโหลดจาก Windows  อย่า build บน Ubuntu

--------------------------------
F0) แพ็ก image เว็บจาก Windows ส่งเข้า Ubuntu ที่ไม่มีเน็ต
--------------------------------
Docker Desktop บน Windows ต้องเป็น Engine running
npm ci ต้องทำบน Windows ที่มีเน็ต  บน Ubuntu จะขึ้น Exit handler never called

  $root = "D:\Users\thanongsak_ho\Desktop\AGV\WebDevLanxin"
  $out = Join-Path $root "dist-ubuntu"
  $null = New-Item -ItemType Directory -Force -Path $out
  docker pull node:22-alpine
  docker pull nginx:1.27-alpine
  docker compose -f "$root\Web\docker-compose.yml" build --no-cache
  docker save -o "$out\marco-api-web.tar" marco-api:local marco-web:local
  Get-Item "$out\marco-api-web.tar"
  scp "$out\marco-api-web.tar" "$root\Web\docker-compose.yml" rcs-user@192.168.1.136:~/Desktop/

บน Ubuntu หลัง SSH

  sudo docker load -i ~/Desktop/marco-api-web.tar
  cp ~/Desktop/docker-compose.yml /home/rcs-user/docker-compose.yml
  sudo docker images --format "{{.Repository}}:{{.Tag}}" | grep -E "marco-api:local|marco-web:local|mysql:8.0"

ถูก      เห็น marco-api:local, marco-web:local, mysql:8.0
         Get-Item บน Windows ขนาดหลายสิบ MB ไม่ใช่ 0
ผิดปกติ  Engine stopped บน Windows = ยัง build ไม่ได้
         load แล้วไม่มีชื่อ = ไฟล์ tar เสียหรือส่งไม่ครบ
         npm ci บน Ubuntu = เครื่องไม่มีเน็ต ห้าม build บนโรงงาน

อย่า sudo docker-compose build บน Ubuntu เครื่องนี้
ใช้แค่ docker load แล้ว docker-compose up -d

อย่าแพ็กลงไฟล์เหล่านี้
  .env
  node_modules
  .git
  frontend/dist
  backend/data/*.json
  deploy/aitech-mysql

อย่า tar ทั้งโฟลเดอร์ Web แบบไม่ตัด
อย่าแพ็กบน Ubuntu โรงงาน จาก /home/rcs-user จะดึง .env และ MySQL ติดไป

ใช้ PowerShell ที่โฟลเดอร์โปรเจกต์
  D:\Users\thanongsak_ho\Desktop\AGV\WebDevLanxin

--------------------------------
F1) ก่อนแพ็กเว็บ ตั้งวันที่เวอร์ชัน
--------------------------------
ถ้าแก้หน้าเว็บ ให้เปลี่ยนวันที่ให้ตรงวันแพ็ก ทั้ง 2 ที่
  Web\frontend\src\constants\config.js   ค่า APP_VERSION
  Web\package.json                       ค่า version

ตัวอย่างวันนี้  2026.09.18
หน้าล็อกอินโรงงานต้องขึ้น v ตามวันที่นี้  ถ้าไม่เปลี่ยน จะดูเหมือนเว็บเก่า

ถูก      ทั้งสองไฟล์เป็นวันที่เดียวกัน
ผิดปกติ  แพ็กแล้วโรงงานยังเป็น v2026.09.16 = ลืมเปลี่ยน หรือยังใช้ไฟล์ .gz เก่า

--------------------------------
F2) แก้เว็บแล้วทำ aitech-web.tar.gz
--------------------------------
เปิด PowerShell แล้ววางทั้งก้อนนี้

  $ErrorActionPreference = "Stop"
  $root = "D:\Users\thanongsak_ho\Desktop\AGV\WebDevLanxin"
  $out = Join-Path $root "dist-ubuntu"
  $stage = Join-Path $root "_pack-ubuntu"
  $webStage = Join-Path $stage "web"
  if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
  $null = New-Item -ItemType Directory -Force -Path $out, $webStage, "$webStage\deploy", "$webStage\frontend", "$webStage\backend\data\monitor-images"
  Copy-Item "$root\Web\package.json" $webStage
  Copy-Item "$root\Web\package-lock.json" $webStage
  Copy-Item "$root\Web\docker-compose.yml" $webStage
  Copy-Item "$root\Web\.env.example" $webStage
  Copy-Item "$root\README-INSTALL.txt" $webStage
  Copy-Item "$root\README-DBEAVER.txt" $webStage
  Get-ChildItem "$root\Web\deploy" -File | Copy-Item -Destination "$webStage\deploy\"
  Copy-Item "$root\Web\frontend\package.json" "$webStage\frontend\"
  Copy-Item "$root\Web\frontend\vite.config.js" "$webStage\frontend\"
  Copy-Item "$root\Web\frontend\jsconfig.json" "$webStage\frontend\"
  Copy-Item "$root\Web\frontend\index.html" "$webStage\frontend\"
  Copy-Item "$root\Web\frontend\src" "$webStage\frontend\src" -Recurse
  Copy-Item "$root\Web\backend\package.json" "$webStage\backend\"
  Copy-Item "$root\Web\backend\src" "$webStage\backend\src" -Recurse
  Copy-Item "$root\Web\backend\data\.gitkeep" "$webStage\backend\data\.gitkeep"
  Copy-Item "$root\Web\backend\data\monitor-images\.gitkeep" "$webStage\backend\data\monitor-images\.gitkeep"
  Copy-Item "$root\Web\shared" "$webStage\shared" -Recurse
  Copy-Item "$root\Web\scripts" "$webStage\scripts" -Recurse
  tar -czf "$out\aitech-web.tar.gz" -C $webStage .
  Remove-Item $stage -Recurse -Force
  Get-Item "$out\aitech-web.tar.gz"

ถูก      ได้ dist-ubuntu\aitech-web.tar.gz ขนาดประมาณ 5 MB
         tar เสร็จแล้วโฟลเดอร์ _pack-ubuntu ถูกลบ
ผิดปกติ  Copy-Item ไม่เจอไฟล์ = path $root ผิด
         ขนาดหลายสิบ MB = แพ็ก node_modules หรือ dist ติด ห้ามส่ง
         ขึ้น Out-Nulldotnet หรือ Out-NullCopy-Item = วางติดกัน ห้ามใช้ไฟล์ที่ได้ วางทั้งก้อนใหม่ในหน้าต่างว่าง

อย่า Copy-Item ทั้งโฟลเดอร์ Web\deploy แบบ -Recurse
เพราะมี aitech-mysql อยู่ ใช้แค่ไฟล์ใน deploy ไม่ copy โฟลเดอร์ย่อย

--------------------------------
F3) แก้ Control AMR / IOT แล้วทำ aitech-locked.tar.gz
--------------------------------
ต้องมี .NET 9 SDK  ตรวจก่อน

  dotnet --version

ถูก      ขึ้น 9.x
ผิดปกติ  command not found = ยังไม่ลง SDK ห้ามแพ็ก

เปิด PowerShell แล้ววางทั้งก้อนนี้

  $ErrorActionPreference = "Stop"
  $root = "D:\Users\thanongsak_ho\Desktop\AGV\WebDevLanxin"
  $out = Join-Path $root "dist-ubuntu"
  $stage = Join-Path $root "_pack-ubuntu"
  $lockedStage = Join-Path $stage "locked"
  $null = New-Item -ItemType Directory -Force -Path $out, "$lockedStage\control-amr", "$lockedStage\control-iot"
  dotnet publish "$root\Control AMR\ControlAmr.csproj" -c Release -r linux-x64 --self-contained true -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:DebugType=None -p:DebugSymbols=false -o "$root\Control AMR\publish-linux"
  dotnet publish "$root\Control IOT\ControlIot.csproj" -c Release -r linux-x64 --self-contained true -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:DebugType=None -p:DebugSymbols=false -o "$root\Control IOT\publish-linux"
  Copy-Item "$root\Control AMR\publish-linux\ControlAmr" "$lockedStage\control-amr\"
  Copy-Item "$root\Control AMR\env.ubuntu.example" "$lockedStage\control-amr\"
  Copy-Item "$root\Control AMR\control-amr.service" "$lockedStage\control-amr\"
  Copy-Item "$root\Control IOT\publish-linux\ControlIot" "$lockedStage\control-iot\"
  Copy-Item "$root\Control IOT\env.ubuntu.example" "$lockedStage\control-iot\"
  Copy-Item "$root\Control IOT\control-iot.service" "$lockedStage\control-iot\"
  Copy-Item "$root\README-INSTALL.txt" "$lockedStage\README-INSTALL.txt"
  tar -czf "$out\aitech-locked.tar.gz" -C $lockedStage control-amr control-iot README-INSTALL.txt
  Remove-Item $stage -Recurse -Force
  Get-Item "$out\aitech-locked.tar.gz"

ถูก      ได้ dist-ubuntu\aitech-locked.tar.gz ขนาดประมาณ 60 MB
         ใน tar มี control-amr/ControlAmr และ control-iot/ControlIot ไม่มีนามสกุล .exe
ผิดปกติ  เจอ ControlAmr.exe = publish ไม่ได้เป็น linux-x64 ห้ามส่ง
         ไม่มีไฟล์ ControlAmr = publish ไม่สำเร็จ
         ขนาดเล็กมาก หรือ 0 byte = แพ็กไม่ครบ ห้ามส่ง
         ขึ้น Out-Nulldotnet = วางติดกัน ห้ามใช้ไฟล์ที่ได้ วางทั้งก้อนใหม่

อย่าใส่ไฟล์ .env ของเครื่องพัฒนาลง tar
โรงงานใช้ .env เดิมที่สำรองไว้ตอนหมวด A
อย่าใช้ dotnet run บน Ubuntu  ชุดนี้เป็น binary ล็อกแล้ว

--------------------------------
F4) ตรวจไฟล์ก่อนส่งโรงงาน
--------------------------------
  $out = "D:\Users\thanongsak_ho\Desktop\AGV\WebDevLanxin\dist-ubuntu"
  Get-ChildItem $out | Format-Table Name, Length, LastWriteTime
  tar -tzf "$out\aitech-web.tar.gz" | findstr /i "aitech-mysql node_modules .git .env frontend/dist"
  tar -tzf "$out\aitech-locked.tar.gz"

ถูก      aitech-web.tar.gz ประมาณ 5 MB  วันที่เป็นวันนี้
         aitech-locked.tar.gz ประมาณ 60 MB
         findstr ของเว็บว่าง = ไม่มี mysql / node_modules / .env / dist
         locked เห็น control-amr/ControlAmr และ control-iot/ControlIot
         มี README-INSTALL.txt ใน dist-ubuntu
ผิดปกติ  findstr ขึ้น aitech-mysql หรือ node_modules = แพ็กผิด ทำ F2 ใหม่
         ขึ้น .env = มีรหัสติดไป ทำ F2 / F3 ใหม่
         ไฟล์วันที่เก่ายังเป็นเมื่อวาน = ยังไม่ได้แพ็กซ้ำหลังแก้โค้ด

--------------------------------
F5) ส่งไป Ubuntu แล้วอัปเดต
--------------------------------
คัดลอกไป Desktop ของเครื่องโรงงาน
  dist-ubuntu\aitech-web.tar.gz
  dist-ubuntu\aitech-locked.tar.gz
  dist-ubuntu\marco-api-web.tar
  dist-ubuntu\docker-compose.yml
  dist-ubuntu\README-INSTALL.txt

บน Ubuntu ต้องเห็น
  ~/Desktop/aitech-web.tar.gz
  ~/Desktop/aitech-locked.tar.gz
  ~/Desktop/marco-api-web.tar

จากนั้นทำหมวด A อย่าทำหมวด B ถ้าเครื่องมี Marco อยู่แล้ว
อัปเดตเว็บบนเครื่องไม่มีเน็ต ต้อง docker load marco-api-web.tar ตามข้อ 1 ก่อน up

ถ้าอัปเดตเฉพาะเว็บ  ยังต้องมี aitech-web.tar.gz และ marco-api-web.tar
ถ้าอัปเดตเฉพาะ Control  ยังต้องมี aitech-locked.tar.gz
หมวด A ถอนของเก่ารอไฟล์ทั้งคู่  ถ้าไม่แก้ Control ให้แพ็ก locked ตัวเดิมซ้ำได้

ถูก      หน้าเว็บเป็น v ตามวันที่ F1  และ Control เป็น active (running)
ผิดปกติ  ยังเป็นเวอร์ชันเก่า = ลืมโหลด image ใหม่ ไปข้อ 1 ในหมวดแก้ที่เจอแล้ว
         Control failed = ไปดู log ตามหมวด C  อย่า down RCS
         ชิป RCS แดงหลังอัปเดต = Settings RCS URL ยังชี้ IP เก่า ไปข้อ 8


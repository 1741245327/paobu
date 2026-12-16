const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");
const os = require("os");

let server;
function startServer() {
  return new Promise((resolve, reject) => {
    const dataDir = path.join(os.homedir(), "Documents", "乐跑管理系统数据");
    fs.mkdirSync(dataDir, { recursive: true });
    const db = new Database(path.join(dataDir, "lerun.db"));
    db.pragma("journal_mode = WAL");
    db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT, platform_id TEXT UNIQUE, user_no TEXT UNIQUE,
        name TEXT NOT NULL, contact TEXT DEFAULT '', note TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT UNIQUE, user_id INTEGER NOT NULL,
        type TEXT NOT NULL, morning_target INTEGER DEFAULT 0, normal_target INTEGER DEFAULT 0,
        note TEXT DEFAULT '', status TEXT DEFAULT '进行中', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id)
      );
      CREATE TABLE IF NOT EXISTS runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, order_id INTEGER NOT NULL,
        run_date TEXT NOT NULL, run_type TEXT NOT NULL, note TEXT DEFAULT '',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(user_id, run_date),
        FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(order_id) REFERENCES orders(id)
      );
      CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT, detail TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);
    const log = (a,d) => db.prepare("INSERT INTO logs(action,detail) VALUES(?,?)").run(a,d);
    const app = express();
    app.use(cors()); app.use(express.json()); app.use(express.static(path.join(__dirname,"public")));
    app.get("/api/summary", (req,res) => {
      const users = db.prepare("SELECT COUNT(*) n FROM users").get().n;
      const orders = db.prepare("SELECT COUNT(*) n FROM orders WHERE status='进行中'").get().n;
      const today = new Date().toISOString().slice(0,10);
      const due = db.prepare(`SELECT r.*,u.name,u.platform_id FROM runs r JOIN users u ON u.id=r.user_id WHERE r.run_date=?`).all(today);
      const overdue = db.prepare(`SELECT o.*,u.name,u.platform_id FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status='进行中'`).all()
        .filter(o => {
          const last = db.prepare("SELECT * FROM runs WHERE order_id=? ORDER BY run_date DESC LIMIT 1").get(o.id);
          return last && last.run_date < today && !db.prepare("SELECT 1 FROM runs WHERE order_id=? AND run_date=?").get(o.id,today);
        }).length;
      res.json({users,orders,todayRuns:due.length,overdue});
    });
    app.get("/api/users", (req,res) => res.json(db.prepare(`SELECT u.*,
      (SELECT COUNT(*) FROM runs r WHERE r.user_id=u.id AND r.run_type='晨跑') morning,
      (SELECT COUNT(*) FROM runs r WHERE r.user_id=u.id AND r.run_type='正常跑') normal,
      (SELECT COUNT(*) FROM runs r WHERE r.user_id=u.id) total
      FROM users u ORDER BY u.id DESC`).all()));
    app.post("/api/users", (req,res) => {
      const {platform_id,user_no,name,contact,note}=req.body;
      if(!name) return res.status(400).json({error:"请填写用户姓名"});
      try { const x=db.prepare("INSERT INTO users(platform_id,user_no,name,contact,note) VALUES(?,?,?,?,?)").run(platform_id||null,user_no||null,name,contact||"",note||"");
        log("新增用户",name); res.json({id:x.lastInsertRowid}); } catch(e){res.status(400).json({error:"用户ID或用户编号已存在，请检查"});}
    });
    app.delete("/api/users/:id", (req,res) => {
      const id=+req.params.id;
      if(db.prepare("SELECT 1 FROM orders WHERE user_id=?").get(id)) return res.status(400).json({error:"该用户存在订单，不能直接删除"});
      db.prepare("DELETE FROM users WHERE id=?").run(id); log("删除用户","用户记录 "+id); res.json({ok:true});
    });
    app.get("/api/orders", (req,res) => res.json(db.prepare(`SELECT o.*,u.name,u.platform_id,
      (SELECT COUNT(*) FROM runs r WHERE r.order_id=o.id AND r.run_type='晨跑') morning_done,
      (SELECT COUNT(*) FROM runs r WHERE r.order_id=o.id AND r.run_type='正常跑') normal_done
      FROM orders o JOIN users u ON u.id=o.user_id ORDER BY o.id DESC`).all()));
    app.post("/api/orders", (req,res) => {
      const {user_id,type,morning_target,normal_target,note}=req.body;
      const no="LR"+Date.now();
      try { const x=db.prepare("INSERT INTO orders(order_no,user_id,type,morning_target,normal_target,note) VALUES(?,?,?,?,?,?)")
        .run(no,+user_id,type,+morning_target||0,+normal_target||0,note||"");
        log("创建订单",no); res.json({id:x.lastInsertRowid}); } catch(e){res.status(400).json({error:"订单创建失败，请检查信息"});}
    });
    app.get("/api/tasks", (req,res) => {
      const today=new Date(); const todayS=today.toISOString().slice(0,10);
      const rows=db.prepare(`SELECT o.*,u.name,u.platform_id,
        (SELECT * FROM runs r WHERE r.order_id=o.id ORDER BY r.run_date DESC,r.id DESC LIMIT 1) last_dummy
        FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status='进行中'`).all();
      const out=rows.map(o=>{
        const last=db.prepare("SELECT * FROM runs WHERE order_id=? ORDER BY run_date DESC,id DESC LIMIT 1").get(o.id);
        let state="待开始", next="", due="";
        if(last){
          const d=new Date(last.run_date+"T00:00:00"); d.setDate(d.getDate()+1);
          due=d.toISOString().slice(0,10);
          next=last.run_type==="晨跑"?"正常跑":"晨跑";
          state=due<todayS?"已逾期":due===todayS?"今日待完成":"等待次日";
          const done=db.prepare("SELECT 1 FROM runs WHERE order_id=? AND run_type=? AND run_date=?").get(o.id,next,due);
          if(done) state="本轮已完成";
        }
        return {...o,last_run:last||null,next_type:next,due_date:due,state};
      });
      res.json(out);
    });
    app.post("/api/runs", (req,res) => {
      const {user_id,order_id,run_date,run_type,note}=req.body;
      const date=run_date||new Date().toISOString().slice(0,10);
      const order=db.prepare("SELECT * FROM orders WHERE id=? AND user_id=?").get(+order_id,+user_id);
      if(!order) return res.status(400).json({error:"请选择属于该用户的有效订单"});
      const last=db.prepare("SELECT * FROM runs WHERE order_id=? ORDER BY run_date DESC,id DESC LIMIT 1").get(+order_id);
      if(last){
        const d=new Date(last.run_date+"T00:00:00"); d.setDate(d.getDate()+1);
        const due=d.toISOString().slice(0,10);
        const expected=last.run_type==="晨跑"?"正常跑":"晨跑";
        if(run_type!==expected || date!==due) return res.status(400).json({error:`按连续任务规则，下一项为${expected}，登记日期必须为${due}`});
      }
      try {
        db.prepare("INSERT INTO runs(user_id,order_id,run_date,run_type,note) VALUES(?,?,?,?,?)").run(+user_id,+order_id,date,run_type,note||"");
        const counts=db.prepare("SELECT run_type,COUNT(*) n FROM runs WHERE order_id=? GROUP BY run_type").all(+order_id);
        const m=counts.find(x=>x.run_type==="晨跑")?.n||0, n=counts.find(x=>x.run_type==="正常跑")?.n||0;
        if(m>=order.morning_target && n>=order.normal_target) db.prepare("UPDATE orders SET status='已完成' WHERE id=?").run(+order_id);
        log("跑步登记",`${date} ${run_type}，订单 ${order.order_no}`); res.json({ok:true});
      } catch(e){res.status(400).json({error:"该用户当天已有跑步记录，或登记信息不符合规则"});}
    });
    app.get("/api/runs", (req,res)=>res.json(db.prepare(`SELECT r.*,u.name,u.platform_id,o.order_no FROM runs r JOIN users u ON u.id=r.user_id JOIN orders o ON o.id=r.order_id ORDER BY r.run_date DESC,r.id DESC`).all()));
    app.get("/api/logs", (req,res)=>res.json(db.prepare("SELECT * FROM logs ORDER BY id DESC LIMIT 300").all()));
    app.get("/api/export", (req,res)=> {
      const users=db.prepare("SELECT * FROM users").all(), orders=db.prepare("SELECT * FROM orders").all(), runs=db.prepare("SELECT * FROM runs").all();
      res.json({users,orders,runs});
    });
    server=app.listen(0,"0.0.0.0",()=> {
      const port=server.address().port;
      resolve(`http://127.0.0.1:${port}`);
      console.log("乐跑管理系统已启动，局域网端口：",port);
    });
    server.on("error",reject);
  });
}
if(require.main===module) startServer().then(url=>console.log("网页地址：",url));
module.exports={startServer};

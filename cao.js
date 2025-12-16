const puppeteer = require('puppeteer');
const fs = require('fs');
const readline = require('readline');

// --- CẤU HÌNH ---
const COOKIE_FILE = 'cookies.json'; 
const OUTPUT_FILE = 'ket_qua_trac_nghiem.csv';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const askQuestion = (query) => new Promise(resolve => rl.question(query, resolve));

// --- HÀM TỰ ĐỘNG CUỘN ---
async function autoScroll(page) {
    await page.evaluate(async () => {
        await new Promise((resolve) => {
            let totalHeight = 0;
            const distance = 100;
            const timer = setInterval(() => {
                const scrollHeight = document.body.scrollHeight;
                window.scrollBy(0, distance);
                totalHeight += distance;
                if (totalHeight >= scrollHeight) {
                    clearInterval(timer);
                    resolve();
                }
            }, 100);
        });
    });
}

(async () => {
    try {
        console.log("--- TOOL CÀO TRẮC NGHIỆM (AUTO LOGIN + CLEAN TEXT) ---");
        
        const targetUrl = await askQuestion("👉 Nhập Link bài trắc nghiệm: ");
        rl.close();

        if (!targetUrl) { console.error("❌ Thiếu Link!"); return; }

        console.log("⏳ Khởi động trình duyệt...");
        const browser = await puppeteer.launch({ 
            headless: false,
            defaultViewport: null,
            args: ['--start-maximized'] 
        });
        const page = await browser.newPage();

        // --- XỬ LÝ LOGIN ---
        if (fs.existsSync(COOKIE_FILE)) {
            console.log(`🍪 Đang đọc cookie từ '${COOKIE_FILE}'...`);
            const cookieContent = fs.readFileSync(COOKIE_FILE, 'utf8');
            try {
                const cookiesJSON = JSON.parse(cookieContent);
                const validCookies = cookiesJSON.map(c => ({
                    name: c.name,
                    value: c.value,
                    domain: c.domain || new URL(targetUrl).hostname,
                    path: c.path || '/',
                    secure: c.secure,
                    httpOnly: c.httpOnly
                }));
                await page.setCookie(...validCookies);
                console.log(`✅ Đã nạp ${validCookies.length} cookies.`);
            } catch (err) {
                console.error("⚠️ Lỗi file JSON:", err.message);
            }
        }

        console.log(`🚀 Đang vào link: ${targetUrl}`);
        await page.goto(targetUrl, { waitUntil: 'networkidle2', timeout: 60000 });

        console.log("👀 Đang tìm câu hỏi...");
        try {
            await page.waitForSelector('.qtext', { timeout: 20000 });
        } catch (e) {
            console.warn("⚠️ Cảnh báo: Chưa thấy .qtext (Kiểm tra lại đăng nhập).");
        }

        console.log("⬇️ Đang cuộn trang...");
        await autoScroll(page);
        await new Promise(r => setTimeout(r, 2000)); 

        // --- CÀO DỮ LIỆU ---
        console.log("⛏️ Đang xử lý dữ liệu...");
        const data = await page.evaluate(() => {
            const questions = document.querySelectorAll('.qtext');
            const answers = document.querySelectorAll('.rightanswer');
            const results = [];

            questions.forEach((qElement, index) => {
                let qText = qElement.innerText.trim();
                let aText = answers[index] ? answers[index].innerText.trim() : '';
                
                // === PHẦN CHỈNH SỬA Ở ĐÂY ===
                // 1. Xóa cụm từ thừa
                aText = aText.replace("The correct answer is:", "");
                
                // 2. Xóa luôn nếu nó là tiếng Việt "Đáp án đúng là:" (đề phòng)
                aText = aText.replace("Đáp án đúng là:", "");
                
                // 3. Cắt khoảng trắng thừa ở 2 đầu sau khi xóa
                aText = aText.trim();
                // ============================

                // Clean text xuống dòng để file CSV không bị lỗi
                qText = qText.replace(/[\r\n]+/g, ' '); 
                aText = aText.replace(/[\r\n]+/g, ' ');

                results.push({ q: qText, a: aText });
            });
            return results;
        });

        // --- XUẤT CSV ---
        const escapeCsv = (text) => {
            if (!text) return '""';
            return '"' + text.replace(/"/g, '""') + '"';
        };

        let csvContent = '\uFEFFSTT,Câu Hỏi,Đáp Án\n';
        data.forEach((item, index) => {
            csvContent += `${index + 1},${escapeCsv(item.q)},${escapeCsv(item.a)}\n`;
        });

        fs.writeFileSync(OUTPUT_FILE, csvContent, 'utf8');
        console.log(`✅ HOÀN TẤT! Đã lưu ${data.length} câu vào '${OUTPUT_FILE}'`);

        await browser.close();

    } catch (error) {
        console.error("❌ LỖI:", error);
    }
})();
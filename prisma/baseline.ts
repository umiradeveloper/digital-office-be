/** Data dasar yang dipakai bersama oleh seed (data uji) dan reset-data (dasar sistem). */

/** Template naskah dinas bawaan. */
export const DOC_TEMPLATES = [
  {
    code: 'SRT', name: 'Surat Keluar', category: 'Surat', description: 'Surat resmi ke pihak luar/internal dengan kepala surat',
    bodyHtml: '<p>Dengan hormat,</p><p style="text-align:justify">Sehubungan dengan [jelaskan latar belakang], bersama ini kami sampaikan bahwa [isi pokok surat].</p><p style="text-align:justify">Demikian surat ini kami sampaikan. Atas perhatian dan kerja sama Bapak/Ibu, kami ucapkan terima kasih.</p>',
  },
  {
    code: 'UND', name: 'Undangan Rapat', category: 'Surat', description: 'Undangan rapat/kegiatan',
    bodyHtml: '<p>Dengan hormat,</p><p style="text-align:justify">Mengharap kehadiran Bapak/Ibu pada kegiatan yang akan diselenggarakan pada:</p><ul><li><strong>Hari/tanggal:</strong> [hari], [tanggal]</li><li><strong>Waktu:</strong> 09.00 WIB – selesai</li><li><strong>Tempat:</strong> Ruang Rapat Lt. 3</li><li><strong>Acara:</strong> {{perihal}}</li></ul><p style="text-align:justify">Mengingat pentingnya acara tersebut, kami mohon Bapak/Ibu hadir tepat waktu. Atas perhatiannya kami ucapkan terima kasih.</p>',
  },
  {
    code: 'MEMO', name: 'Memo Internal', category: 'Memo', description: 'Nota dinas antar-unit tanpa kepala surat',
    bodyHtml: '<p><strong>Dari:</strong> {{pembuat}}, {{jabatan_pembuat}} — {{unit}}</p><p style="text-align:justify">Menindaklanjuti [rujukan], dengan ini disampaikan hal-hal sebagai berikut:</p><ol><li>[poin pertama]</li><li>[poin kedua]</li></ol><p>Demikian disampaikan untuk dapat dilaksanakan.</p>',
  },
  {
    code: 'BA', name: 'Berita Acara', category: 'Berita Acara', description: 'Berita acara serah terima / pemeriksaan',
    bodyHtml: '<p style="text-align:justify">Pada hari ini, {{tanggal}}, bertempat di {{tempat}}, kami yang bertanda tangan di bawah ini telah melaksanakan [kegiatan] dengan hasil sebagai berikut:</p><ol><li>[hasil pertama]</li><li>[hasil kedua]</li></ol><p style="text-align:justify">Demikian berita acara ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.</p>',
  },
  {
    code: 'ST', name: 'Surat Tugas', category: 'Surat Tugas', description: 'Penugasan pegawai',
    bodyHtml: '<p style="text-align:justify">Yang bertanda tangan di bawah ini menugaskan kepada:</p><ul><li><strong>Nama:</strong> [nama pegawai]</li><li><strong>Jabatan:</strong> [jabatan]</li></ul><p style="text-align:justify">Untuk melaksanakan [uraian tugas] pada [tanggal pelaksanaan] di [lokasi].</p><p style="text-align:justify">Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.</p>',
  },
];

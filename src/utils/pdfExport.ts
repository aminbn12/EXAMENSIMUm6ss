import { jsPDF } from 'jspdf';
import { RoomLayout, Seat } from '../types';

interface OrderedBlock {
  blockId: string;
  title?: string;
  seats: Seat[];
  rows: number[];
  cols: number;
}

interface RoomNumberingInfo {
  seatNumbers: Map<string, number>;
  blocks: OrderedBlock[];
  activeCount: number;
  totalCount: number;
  minNumber: number | null;
  maxNumber: number | null;
}

const PAGE_W = 297; // A4 landscape width (mm)
const PAGE_H = 210; // A4 landscape height (mm)

const getSeatBlockId = (seat: Seat): string => seat.blockId || 'default';

const slugifyFilename = (text: string): string => {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'export';
};

const formatDateLabel = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const formatDateFile = (date: Date): string => {
  return date.toISOString().split('T')[0];
};

const getOrderedRoomBlocks = (room: RoomLayout): OrderedBlock[] => {
  const visibleSeats = room.seats.filter(s => !s.isHidden);
  const blocksMap = new Map<string, Seat[]>();

  visibleSeats.forEach(s => {
    const bid = getSeatBlockId(s);
    if (!blocksMap.has(bid)) blocksMap.set(bid, []);
    blocksMap.get(bid)!.push(s);
  });

  const blockIds = Array.from(blocksMap.keys());
  if (room.blockOrder) {
    blockIds.sort((a, b) => {
      const indexA = room.blockOrder!.indexOf(a);
      const indexB = room.blockOrder!.indexOf(b);
      if (indexA === -1 && indexB === -1) return a.localeCompare(b);
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    });
  } else {
    blockIds.sort();
  }

  return blockIds.map((blockId, index) => {
    const seats = [...blocksMap.get(blockId)!].sort((a, b) =>
      a.row !== b.row ? a.row - b.row : a.col - b.col
    );
    const rows = Array.from(new Set(seats.map(s => s.row))).sort((a, b) => a - b);
    const cols = seats.length > 0 ? Math.max(...seats.map(s => s.col)) + 1 : 0;
    const defaultTitle = blockIds.length > 1 ? `Bloc ${index + 1}` : undefined;
    const title = room.blockNames?.[blockId]?.trim() || defaultTitle;
    return { blockId, title, seats, rows, cols };
  });
};

const computeRoomNumbering = (allRooms: RoomLayout[], targetRoom: RoomLayout): RoomNumberingInfo => {
  let globalOffset = 0;
  for (const r of allRooms) {
    if (r.id === targetRoom.id) break;
    globalOffset += r.seats.filter(s => s.isActive && !s.isHidden).length;
  }

  const blocks = getOrderedRoomBlocks(targetRoom);
  const seatNumbers = new Map<string, number>();
  let counter = globalOffset;
  let minNumber: number | null = null;
  let maxNumber: number | null = null;
  let totalCount = 0;

  for (const block of blocks) {
    for (const seat of block.seats) {
      totalCount++;
      if (seat.isActive) {
        counter++;
        seatNumbers.set(seat.id, counter);
        if (minNumber === null) minNumber = counter;
        maxNumber = counter;
      }
    }
  }

  return {
    seatNumbers,
    blocks,
    activeCount: counter - globalOffset,
    totalCount,
    minNumber,
    maxNumber,
  };
};

const drawHeader = (doc: jsPDF, dateStr: string, subtitle?: string) => {
  // Deep slate header bar
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, PAGE_W, 19, 'F');

  // Indigo accent strip
  doc.setFillColor(79, 70, 229);
  doc.rect(0, 19, PAGE_W, 1.5, 'F');

  // Brand logo mark
  doc.setFillColor(79, 70, 229);
  doc.roundedRect(12, 4.5, 10, 10, 2, 2, 'F');
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.5);
  doc.rect(14.3, 6.8, 5.4, 5.4, 'S');
  doc.line(14.3, 9.5, 19.7, 9.5);
  doc.line(17, 9.5, 17, 12.2);

  // Title
  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('EXAMENSIM PRO', 25, 10.2);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text("PLANIFICATION & CAPACITE DES SALLES D'EXAMEN", 25, 14.5);

  // Right side metadata
  if (subtitle) {
    doc.setTextColor(165, 180, 252);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(subtitle, PAGE_W - 12, 9.5, { align: 'right' });
  }

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text(`Genere le ${dateStr}`, PAGE_W - 12, subtitle ? 14.5 : 11.5, { align: 'right' });
};

const drawFooter = (doc: jsPDF, pageNum: number, totalPages: number, showLegend: boolean) => {
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(12, PAGE_H - 11, PAGE_W - 12, PAGE_H - 11);

  if (showLegend) {
    let lx = 12;
    const ly = PAGE_H - 6.8;

    // Active seat swatch
    doc.setFillColor(16, 185, 129);
    doc.setDrawColor(5, 150, 105);
    doc.setLineWidth(0.25);
    doc.roundedRect(lx, ly - 2.3, 4.5, 2.4, 0.4, 0.4, 'FD');
    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('Place active', lx + 6, ly);

    lx += 27;
    // Inactive seat swatch
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(lx, ly - 2.3, 4.5, 2.4, 0.4, 0.4, 'FD');
    doc.text('Place libre / inactive', lx + 6, ly);

    lx += 39;
    // Number badge swatch
    doc.setFillColor(79, 70, 229);
    doc.circle(lx + 1.8, ly - 1.1, 1.8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.text('1', lx + 1.8, ly - 0.5, { align: 'center' });
    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text("N° d'attribution global", lx + 5.2, ly);
  } else {
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text('EXAMENSIM PRO - Document de planification', 12, PAGE_H - 6.5);
  }

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text(`Page ${pageNum} / ${totalPages}`, PAGE_W - 12, PAGE_H - 6.5, { align: 'right' });
};

const drawStatPill = (
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  accentRgb: [number, number, number]
) => {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 2, 2, 'FD');

  doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.roundedRect(x, y, 1.8, h, 0.8, 0.8, 'F');

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.text(label.toUpperCase(), x + 4.5, y + 4.2);

  doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(value, x + 4.5, y + 9.8);
};

const drawRoomPage = (
  doc: jsPDF,
  allRooms: RoomLayout[],
  room: RoomLayout,
  dateStr: string,
  pageNum: number,
  totalPages: number,
  proposalTitle?: string
) => {
  const info = computeRoomNumbering(allRooms, room);

  drawHeader(doc, dateStr, proposalTitle ? `Configuration : ${proposalTitle}` : undefined);

  // Room title & stats strip
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(room.name.toUpperCase(), 12, 33.5);

  const rangeText =
    info.minNumber !== null && info.maxNumber !== null
      ? `#${info.minNumber} - #${info.maxNumber}`
      : 'Aucune';
  const pct = info.totalCount > 0 ? Math.round((info.activeCount / info.totalCount) * 100) : 0;

  const pillY = 24.5;
  const pillH = 12;
  drawStatPill(doc, PAGE_W - 12 - 38, pillY, 38, pillH, 'Plage', rangeText, [51, 65, 85]);
  drawStatPill(doc, PAGE_W - 12 - 38 - 41, pillY, 38, pillH, 'Capacite', `${info.totalCount} places`, [79, 70, 229]);
  drawStatPill(
    doc,
    PAGE_W - 12 - 38 - 82,
    pillY,
    38,
    pillH,
    'Places actives',
    `${info.activeCount} (${pct}%)`,
    [5, 150, 105]
  );

  // Main viewport container
  const areaX = 12;
  const areaY = 40;
  const areaW = PAGE_W - 24;
  const areaH = PAGE_H - 55;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.roundedRect(areaX, areaY, areaW, areaH, 3.5, 3.5, 'FD');

  if (info.blocks.length === 0) {
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.text('Aucune place configuree dans cette salle.', areaX + areaW / 2, areaY + areaH / 2, {
      align: 'center',
    });
    drawFooter(doc, pageNum, totalPages, true);
    return;
  }

  // Compute uniform scale in abstract "seat cell" units so all blocks fit side-by-side cleanly
  const ROW_LABEL_UNITS = 1.05;
  const BLOCK_PAD_X_UNITS = 0.55;
  const BLOCK_PAD_Y_UNITS = 0.55;
  const BLOCK_TITLE_UNITS = 0.95;
  const BLOCK_GAP_UNITS = 0.9;

  const blockUnitDims = info.blocks.map(block => {
    const hasTitle = Boolean(block.title);
    const wUnits = BLOCK_PAD_X_UNITS * 2 + ROW_LABEL_UNITS + Math.max(block.cols, 1);
    const hUnits =
      BLOCK_PAD_Y_UNITS * 2 +
      (hasTitle ? BLOCK_TITLE_UNITS : 0) +
      Math.max(block.rows.length, 1);
    return { wUnits, hUnits, hasTitle };
  });

  const totalUnitsW =
    blockUnitDims.reduce((sum, d) => sum + d.wUnits, 0) +
    Math.max(info.blocks.length - 1, 0) * BLOCK_GAP_UNITS;
  const maxUnitsH = Math.max(...blockUnitDims.map(d => d.hUnits));

  const innerPad = 6;
  const usableW = areaW - innerPad * 2;
  const usableH = areaH - innerPad * 2;

  const cellSize = Math.min(usableW / totalUnitsW, usableH / maxUnitsH, 14.5);

  const totalDrawW = totalUnitsW * cellSize;
  const maxDrawH = maxUnitsH * cellSize;

  let cursorX = areaX + (areaW - totalDrawW) / 2;
  const startY = areaY + (areaH - maxDrawH) / 2;

  info.blocks.forEach((block, bIdx) => {
    const dim = blockUnitDims[bIdx];
    const blockW = dim.wUnits * cellSize;
    const blockH = dim.hUnits * cellSize;
    const blockX = cursorX;
    const blockY = startY + (maxDrawH - blockH) / 2;

    // Block card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(blockX, blockY, blockW, blockH, 2.5, 2.5, 'FD');

    const padX = BLOCK_PAD_X_UNITS * cellSize;
    const padY = BLOCK_PAD_Y_UNITS * cellSize;
    let gridTopY = blockY + padY;

    // Block title
    if (block.title) {
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(6.5, Math.min(9.5, cellSize * 0.78)));
      doc.text(block.title.toUpperCase(), blockX + blockW / 2, gridTopY + cellSize * 0.55, {
        align: 'center',
      });
      gridTopY += BLOCK_TITLE_UNITS * cellSize;
    }

    const rowLabelW = ROW_LABEL_UNITS * cellSize;
    const dividerX = blockX + padX + rowLabelW - cellSize * 0.14;
    const seatsStartX = blockX + padX + rowLabelW;

    // Subtle divider between row labels and seats
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(dividerX, gridTopY, dividerX, gridTopY + block.rows.length * cellSize);

    // Row labels
    const rowIndexMap = new Map<number, number>(block.rows.map((r, idx) => [r, idx]));
    const rowFontSize = Math.max(5.2, Math.min(8, cellSize * 0.62));
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(rowFontSize);

    block.rows.forEach((r, rIdx) => {
      const cy = gridTopY + rIdx * cellSize + cellSize * 0.56;
      doc.text(`R${r + 1}`, dividerX - cellSize * 0.16, cy, { align: 'right' });
    });

    // Seats
    const deskW = cellSize * 0.68;
    const deskH = cellSize * 0.34;
    const chairW = cellSize * 0.42;
    const chairH = cellSize * 0.18;
    const badgeR = Math.max(1.55, Math.min(2.65, cellSize * 0.24));

    block.seats.forEach(seat => {
      const rIdx = rowIndexMap.get(seat.row) ?? 0;
      const cellX = seatsStartX + seat.col * cellSize;
      const cellY = gridTopY + rIdx * cellSize;
      const centerX = cellX + cellSize / 2;
      const deskX = centerX - deskW / 2;
      const deskY = cellY + cellSize * 0.28;
      const chairX = centerX - chairW / 2;
      const chairY = deskY + deskH + cellSize * 0.05;

      if (seat.isActive) {
        // Active desk
        doc.setFillColor(16, 185, 129);
        doc.setDrawColor(5, 150, 105);
        doc.setLineWidth(0.22);
        doc.roundedRect(deskX, deskY, deskW, deskH, 0.35, 0.35, 'FD');

        // Active chair
        doc.setFillColor(167, 243, 208);
        doc.setDrawColor(16, 185, 129);
        doc.roundedRect(chairX, chairY, chairW, chairH, 0.25, 0.25, 'FD');

        // Number badge
        const num = info.seatNumbers.get(seat.id);
        if (num !== undefined) {
          const numStr = String(num);
          const badgeW = numStr.length >= 3 ? badgeR * 2.55 : badgeR * 2.05;
          const badgeH = badgeR * 1.65;
          const badgeX = deskX - badgeW * 0.22;
          const badgeY = deskY - badgeH * 0.58;

          doc.setFillColor(79, 70, 229);
          doc.roundedRect(badgeX, badgeY, badgeW, badgeH, badgeH / 2, badgeH / 2, 'F');

          doc.setTextColor(255, 255, 255);
          doc.setFont('helvetica', 'bold');
          const numFont = Math.max(4.4, Math.min(6.4, badgeH * 1.9));
          doc.setFontSize(numFont);
          doc.text(numStr, badgeX + badgeW / 2, badgeY + badgeH * 0.72, { align: 'center' });
        }
      } else {
        // Inactive desk
        doc.setFillColor(226, 232, 240);
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.2);
        doc.roundedRect(deskX, deskY, deskW, deskH, 0.35, 0.35, 'FD');

        // Inactive chair
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(148, 163, 184);
        doc.roundedRect(chairX, chairY, chairW, chairH, 0.25, 0.25, 'FD');
      }
    });

    cursorX += blockW + BLOCK_GAP_UNITS * cellSize;
  });

  drawFooter(doc, pageNum, totalPages, true);
};

const drawSummaryPage = (
  doc: jsPDF,
  rooms: RoomLayout[],
  includedRooms: RoomLayout[],
  dateStr: string,
  totalPages: number,
  proposalTitle?: string
) => {
  drawHeader(doc, dateStr, proposalTitle ? `Configuration : ${proposalTitle}` : 'Rapport complet');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('RECAPITULATIF GLOBAL DES SALLES', 12, 33);

  const roomInfos = rooms.map(room => ({
    room,
    info: computeRoomNumbering(rooms, room),
  }));

  const totalActive = roomInfos.reduce((s, r) => s + r.info.activeCount, 0);
  const totalPossible = roomInfos.reduce((s, r) => s + r.info.totalCount, 0);
  const activeRoomsCount = roomInfos.filter(r => r.info.activeCount > 0).length;
  const globalPct = totalPossible > 0 ? Math.round((totalActive / totalPossible) * 100) : 0;

  // 4 KPI Cards
  const kpiY = 39;
  const kpiH = 16;
  const kpiGap = 6;
  const kpiW = (PAGE_W - 24 - kpiGap * 3) / 4;

  const drawKpi = (idx: number, label: string, val: string, rgb: [number, number, number]) => {
    const x = 12 + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, kpiY, kpiW, kpiH, 2.5, 2.5, 'FD');
    doc.setFillColor(rgb[0], rgb[1], rgb[2]);
    doc.roundedRect(x, kpiY, 2.2, kpiH, 1, 1, 'F');

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.text(label.toUpperCase(), x + 6, kpiY + 5.5);

    doc.setTextColor(rgb[0], rgb[1], rgb[2]);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(val, x + 6, kpiY + 12.8);
  };

  drawKpi(0, 'Places actives', String(totalActive), [5, 150, 105]);
  drawKpi(1, 'Capacite maximale', String(totalPossible), [79, 70, 229]);
  drawKpi(2, "Taux d'occupation", `${globalPct}%`, [51, 65, 85]);
  drawKpi(3, 'Salles utilisees', `${activeRoomsCount} / ${rooms.length}`, [15, 23, 42]);

  // Table
  const tableX = 12;
  const tableY = 63;
  const tableW = PAGE_W - 24;
  const headerH = 10;
  const availableRowsH = PAGE_H - 100;
  const rowH = Math.max(6.8, Math.min(10.5, availableRowsH / Math.max(roomInfos.length, 1)));
  const rowTextOffset = rowH * 0.65;
  const rowFontSize = rowH < 8 ? 7.5 : 9;

  const cols = [
    { label: 'SALLE', x: tableX + 5, align: 'left' as const },
    { label: 'BLOCS', x: tableX + 105, align: 'center' as const },
    { label: 'PLACES ACTIVES', x: tableX + 145, align: 'center' as const },
    { label: 'CAPACITE TOTALE', x: tableX + 185, align: 'center' as const },
    { label: 'PLAGE DE NUMEROS', x: tableX + 228, align: 'center' as const },
    { label: 'OCCUPATION', x: tableX + tableW - 6, align: 'right' as const },
  ];

  // Table Header
  doc.setFillColor(30, 41, 59);
  doc.roundedRect(tableX, tableY, tableW, headerH, 2, 2, 'F');
  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  cols.forEach(c => {
    doc.text(c.label, c.x, tableY + 6.4, { align: c.align });
  });

  // Table Rows
  let curY = tableY + headerH;

  roomInfos.forEach(({ room, info }, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(tableX, curY, tableW, rowH, 'F');
    } else {
      doc.setFillColor(255, 255, 255);
      doc.rect(tableX, curY, tableW, rowH, 'F');
    }

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(tableX, curY + rowH, tableX + tableW, curY + rowH);

    const pct = info.totalCount > 0 ? Math.round((info.activeCount / info.totalCount) * 100) : 0;
    const range =
      info.minNumber !== null && info.maxNumber !== null
        ? `#${info.minNumber} - #${info.maxNumber}`
        : '-';

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(rowFontSize);
    doc.text(room.name, cols[0].x, curY + rowTextOffset);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.text(String(info.blocks.length), cols[1].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(info.activeCount > 0 ? 5 : 148, info.activeCount > 0 ? 150 : 163, info.activeCount > 0 ? 105 : 184);
    doc.setFont('helvetica', 'bold');
    doc.text(String(info.activeCount), cols[2].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.text(String(info.totalCount), cols[3].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(79, 70, 229);
    doc.setFont('helvetica', 'bold');
    doc.text(range, cols[4].x, curY + rowTextOffset, { align: 'center' });

    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.text(`${pct}%`, cols[5].x, curY + rowTextOffset, { align: 'right' });

    curY += rowH;
  });

  // Total Footer Row
  const footerRowH = 10;
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(165, 180, 252);
  doc.setLineWidth(0.35);
  doc.roundedRect(tableX, curY + 1, tableW, footerRowH, 1.5, 1.5, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('TOTAL GENERAL', cols[0].x, curY + 7.4);
  doc.setTextColor(5, 150, 105);
  doc.text(String(totalActive), cols[2].x, curY + 7.4, { align: 'center' });
  doc.setTextColor(79, 70, 229);
  doc.text(String(totalPossible), cols[3].x, curY + 7.4, { align: 'center' });
  doc.setTextColor(79, 70, 229);
  doc.text(totalActive > 0 ? `#1 - #${totalActive}` : '-', cols[4].x, curY + 7.4, { align: 'center' });
  doc.setTextColor(15, 23, 42);
  doc.text(`${globalPct}%`, cols[5].x, curY + 7.4, { align: 'right' });

  // Footnote explaining included pages
  const noteY = curY + footerRowH + 8;
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  const includedNames = includedRooms.map(r => r.name).join(', ');
  doc.text(
    `Plans detailles inclus dans ce document (${includedRooms.length} salle${includedRooms.length > 1 ? 's' : ''}) : ${includedNames}`,
    tableX,
    Math.min(noteY, PAGE_H - 16),
    { maxWidth: tableW }
  );

  drawFooter(doc, 1, totalPages, false);
};

export const exportRoomToPdf = (
  allRooms: RoomLayout[],
  room: RoomLayout,
  proposalTitle?: string
) => {
  const now = new Date();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  drawRoomPage(doc, allRooms, room, formatDateLabel(now), 1, 1, proposalTitle?.trim() || undefined);

  const fileName = `plan-${slugifyFilename(room.name)}-${formatDateFile(now)}.pdf`;
  doc.save(fileName);
};

export const exportAllRoomsToPdf = (rooms: RoomLayout[], proposalTitle?: string) => {
  const now = new Date();
  const dateStr = formatDateLabel(now);
  const cleanTitle = proposalTitle?.trim() || undefined;

  // Include rooms with at least 1 active seat; if none are active, include all rooms
  const activeRooms = rooms.filter(r => r.seats.some(s => s.isActive && !s.isHidden));
  const includedRooms = activeRooms.length > 0 ? activeRooms : rooms;
  const totalPages = 1 + includedRooms.length;

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  drawSummaryPage(doc, rooms, includedRooms, dateStr, totalPages, cleanTitle);

  includedRooms.forEach((room, idx) => {
    doc.addPage('a4', 'landscape');
    drawRoomPage(doc, rooms, room, dateStr, idx + 2, totalPages, cleanTitle);
  });

  const baseName = cleanTitle ? slugifyFilename(cleanTitle) : 'planning-complet';
  const fileName = `examensim-${baseName}-${formatDateFile(now)}.pdf`;
  doc.save(fileName);
};

import { ExamGroup, ExamSessionInfo, RoomLayout, Seat, Student } from '../types';

export const DEFAULT_EXAM_GROUPS: ExamGroup[] = [
  { id: 'grp-1', name: 'Promo A', color: '#10b981' },
  { id: 'grp-2', name: 'Promo B', color: '#0ea5e9' },
  { id: 'grp-3', name: 'Promo C', color: '#f59e0b' },
  { id: 'grp-4', name: 'Promo D', color: '#ec4899' },
];

export const GROUP_COLOR_PALETTE = [
  '#10b981', // emerald
  '#0ea5e9', // sky
  '#f59e0b', // amber
  '#ec4899', // pink
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#f97316', // orange
  '#ef4444', // red
];

export const DEFAULT_SESSION_INFO: ExamSessionInfo = {
  title: '',
  date: '',
  time: '',
  duration: '',
  targetStudents: 0,
  supervisorRatio: 25,
  minSupervisors: 2,
};

export type RoomPresetType = 'checkerboard' | 'checkerboard-alt' | 'alt-cols' | 'alt-rows';
export type GroupMixMode = 'alternate-seat' | 'alternate-col' | 'alternate-row';
export type AssignmentStrategy = 'alphabetical' | 'random' | 'group-interleaved';

export const getSeatBlockId = (seat: Seat): string => seat.blockId || 'default';

export const getOrderedBlockIds = (room: RoomLayout): string[] => {
  const blocksSet = new Set<string>();
  room.seats.forEach(s => {
    if (!s.isHidden) blocksSet.add(getSeatBlockId(s));
  });
  const blockIds = Array.from(blocksSet);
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
  return blockIds;
};

export const getOrderedVisibleSeats = (room: RoomLayout): Seat[] => {
  const blocksMap = new Map<string, Seat[]>();
  room.seats.forEach(s => {
    if (s.isHidden) return;
    const bid = getSeatBlockId(s);
    if (!blocksMap.has(bid)) blocksMap.set(bid, []);
    blocksMap.get(bid)!.push(s);
  });

  const blockIds = getOrderedBlockIds(room);
  const ordered: Seat[] = [];
  for (const bid of blockIds) {
    const seats = [...(blocksMap.get(bid) || [])].sort((a, b) =>
      a.row !== b.row ? a.row - b.row : a.col - b.col
    );
    ordered.push(...seats);
  }
  return ordered;
};

export const computeAllSeatNumbers = (rooms: RoomLayout[]): Map<string, number> => {
  const map = new Map<string, number>();
  let counter = 0;
  for (const room of rooms) {
    const ordered = getOrderedVisibleSeats(room);
    for (const seat of ordered) {
      if (seat.isActive) {
        counter++;
        map.set(seat.id, counter);
      }
    }
  }
  return map;
};

export const computeSupervisorsCount = (
  activeSeats: number,
  ratio: number,
  minSupervisors: number
): number => {
  if (activeSeats <= 0) return 0;
  const safeRatio = Math.max(1, ratio || 25);
  const safeMin = Math.max(1, minSupervisors || 1);
  return Math.max(safeMin, Math.ceil(activeSeats / safeRatio));
};

export const applyPresetToRoom = (room: RoomLayout, preset: RoomPresetType): RoomLayout => {
  return {
    ...room,
    seats: room.seats.map(seat => {
      if (seat.isHidden) return seat;
      let isActive = seat.isActive;
      switch (preset) {
        case 'checkerboard':
          isActive = (seat.row + seat.col) % 2 === 0;
          break;
        case 'checkerboard-alt':
          isActive = (seat.row + seat.col) % 2 === 1;
          break;
        case 'alt-cols':
          isActive = seat.col % 2 === 0;
          break;
        case 'alt-rows':
          isActive = seat.row % 2 === 0;
          break;
      }
      return { ...seat, isActive };
    }),
  };
};

export const fillExactSeatsInRoom = (
  room: RoomLayout,
  count: number,
  preferSpaced: boolean
): RoomLayout => {
  const ordered = getOrderedVisibleSeats(room);
  const target = Math.max(0, Math.min(count, ordered.length));
  const selectedIds = new Set<string>();

  if (preferSpaced) {
    // Pass 1: checkerboard seats first
    for (const seat of ordered) {
      if (selectedIds.size >= target) break;
      if ((seat.row + seat.col) % 2 === 0) selectedIds.add(seat.id);
    }
    // Pass 2: remaining seats if more needed
    for (const seat of ordered) {
      if (selectedIds.size >= target) break;
      selectedIds.add(seat.id);
    }
  } else {
    for (let i = 0; i < target; i++) {
      selectedIds.add(ordered[i].id);
    }
  }

  return {
    ...room,
    seats: room.seats.map(seat =>
      seat.isHidden ? seat : { ...seat, isActive: selectedIds.has(seat.id) }
    ),
  };
};

export const applyGroupMixToRoom = (
  room: RoomLayout,
  groupIds: string[],
  mode: GroupMixMode
): RoomLayout => {
  if (groupIds.length === 0) return room;
  const ordered = getOrderedVisibleSeats(room);
  const activeSeats = ordered.filter(s => s.isActive);
  const assignedMap = new Map<string, string>();

  activeSeats.forEach((seat, idx) => {
    let gIndex = 0;
    if (mode === 'alternate-seat') {
      gIndex = idx % groupIds.length;
    } else if (mode === 'alternate-col') {
      gIndex = Math.abs(seat.col) % groupIds.length;
    } else {
      gIndex = Math.abs(seat.row) % groupIds.length;
    }
    assignedMap.set(seat.id, groupIds[gIndex]);
  });

  return {
    ...room,
    seats: room.seats.map(seat => {
      if (!seat.isActive || seat.isHidden) return seat;
      const gid = assignedMap.get(seat.id);
      return gid ? { ...seat, groupId: gid } : seat;
    }),
  };
};

const splitCsvLine = (line: string, delimiter: string): string[] => {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
};

export const parseStudentsCsv = (rawText: string): Student[] => {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  const lines = cleaned.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  // Detect delimiter (semicolon, tab, or comma)
  const sample = lines[0];
  const counts = {
    ';': (sample.match(/;/g) || []).length,
    '\t': (sample.match(/\t/g) || []).length,
    ',': (sample.match(/,/g) || []).length,
  };
  let delimiter = ',';
  if (counts[';'] >= counts[','] && counts[';'] >= counts['\t'] && counts[';'] > 0) {
    delimiter = ';';
  } else if (counts['\t'] > counts[','] && counts['\t'] > 0) {
    delimiter = '\t';
  }

  const firstRow = splitCsvLine(lines[0], delimiter).map(c =>
    c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  );

  const headerKeywords = ['nom', 'prenom', 'cne', 'code', 'apogee', 'id', 'groupe', 'promo', 'filiere', 'name', 'first', 'last', 'student', 'etudiant'];
  const hasHeader = firstRow.some(cell => headerKeywords.some(k => cell.includes(k)));

  let codeIdx = -1;
  let lastIdx = -1;
  let firstIdx = -1;
  let groupIdx = -1;
  let fullNameIdx = -1;

  if (hasHeader) {
    firstRow.forEach((cell, i) => {
      if (codeIdx === -1 && (cell.includes('cne') || cell.includes('code') || cell.includes('apogee') || cell === 'id' || cell.includes('matricule'))) {
        codeIdx = i;
      } else if (firstIdx === -1 && (cell.includes('prenom') || cell.includes('first'))) {
        firstIdx = i;
      } else if (lastIdx === -1 && (cell.includes('nom') || cell.includes('last'))) {
        if (cell.includes('prenom') || cell.includes('complet')) {
          fullNameIdx = i;
        } else {
          lastIdx = i;
        }
      } else if (groupIdx === -1 && (cell.includes('groupe') || cell.includes('promo') || cell.includes('filiere') || cell.includes('classe') || cell.includes('group'))) {
        groupIdx = i;
      } else if (fullNameIdx === -1 && (cell.includes('etudiant') || cell.includes('student') || cell === 'name')) {
        fullNameIdx = i;
      }
    });
  }

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const students: Student[] = [];

  dataLines.forEach((line, idx) => {
    const cells = splitCsvLine(line, delimiter);
    if (cells.every(c => !c)) return;

    let code = '';
    let lastName = '';
    let firstName = '';
    let group = '';

    if (hasHeader && (lastIdx !== -1 || firstIdx !== -1 || fullNameIdx !== -1)) {
      if (codeIdx !== -1) code = cells[codeIdx] || '';
      if (groupIdx !== -1) group = cells[groupIdx] || '';
      if (lastIdx !== -1) lastName = cells[lastIdx] || '';
      if (firstIdx !== -1) firstName = cells[firstIdx] || '';
      if (!lastName && !firstName && fullNameIdx !== -1) {
        const parts = (cells[fullNameIdx] || '').split(/\s+/).filter(Boolean);
        lastName = parts[0] || '';
        firstName = parts.slice(1).join(' ');
      }
    } else if (cells.length === 1) {
      const parts = cells[0].split(/\s+/).filter(Boolean);
      lastName = parts[0] || '';
      firstName = parts.slice(1).join(' ');
    } else if (cells.length === 2) {
      lastName = cells[0];
      firstName = cells[1];
    } else if (cells.length === 3) {
      // Heuristic: if first cell looks like an ID/code (has digits), treat as Code;Nom;Prénom
      if (/\d/.test(cells[0])) {
        code = cells[0];
        lastName = cells[1];
        firstName = cells[2];
      } else {
        lastName = cells[0];
        firstName = cells[1];
        group = cells[2];
      }
    } else {
      code = cells[0];
      lastName = cells[1];
      firstName = cells[2];
      group = cells[3] || '';
    }

    if (!lastName && !firstName) return;

    students.push({
      id: `stu-${idx}-${Date.now()}`,
      lastName: lastName.trim(),
      firstName: firstName.trim(),
      code: code.trim() || undefined,
      group: group.trim() || undefined,
    });
  });

  return students;
};

export const assignStudentsToRooms = (
  rooms: RoomLayout[],
  students: Student[],
  strategy: AssignmentStrategy
): Record<string, Student> => {
  if (students.length === 0) return {};

  // Collect all active seats in global reading order
  const activeSeats: Seat[] = [];
  for (const room of rooms) {
    const ordered = getOrderedVisibleSeats(room);
    for (const seat of ordered) {
      if (seat.isActive) activeSeats.push(seat);
    }
  }

  let orderedStudents: Student[] = [...students];

  if (strategy === 'alphabetical') {
    orderedStudents.sort((a, b) => {
      const cmp = a.lastName.localeCompare(b.lastName, 'fr', { sensitivity: 'base' });
      return cmp !== 0 ? cmp : a.firstName.localeCompare(b.firstName, 'fr', { sensitivity: 'base' });
    });
  } else if (strategy === 'random') {
    for (let i = orderedStudents.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [orderedStudents[i], orderedStudents[j]] = [orderedStudents[j], orderedStudents[i]];
    }
  } else if (strategy === 'group-interleaved') {
    // Round-robin across student groups so adjacent seats belong to different groups
    const buckets = new Map<string, Student[]>();
    orderedStudents
      .sort((a, b) => a.lastName.localeCompare(b.lastName, 'fr', { sensitivity: 'base' }))
      .forEach(s => {
        const key = s.group || '_default';
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(s);
      });

    const keys = Array.from(buckets.keys()).sort();
    const interleaved: Student[] = [];
    let remaining = true;
    while (remaining) {
      remaining = false;
      for (const key of keys) {
        const list = buckets.get(key)!;
        if (list.length > 0) {
          interleaved.push(list.shift()!);
          if (list.length > 0) remaining = true;
        }
      }
    }
    orderedStudents = interleaved;
  }

  const result: Record<string, Student> = {};
  const limit = Math.min(activeSeats.length, orderedStudents.length);
  for (let i = 0; i < limit; i++) {
    result[activeSeats[i].id] = orderedStudents[i];
  }
  return result;
};

const escapeCsvField = (val: string): string => {
  if (/[;"\r\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
};

export const exportAssignmentsToCsv = (
  rooms: RoomLayout[],
  assignments: Record<string, Student>,
  groups: ExamGroup[]
): string => {
  const seatNumbers = computeAllSeatNumbers(rooms);
  const groupMap = new Map(groups.map(g => [g.id, g.name]));
  const rows: string[] = [
    ['N° Place', 'Salle', 'Bloc', 'Rangée', 'Colonne', 'PMR', 'Groupe Place', 'Code', 'Nom', 'Prénom', 'Groupe Étudiant']
      .map(escapeCsvField)
      .join(';'),
  ];

  for (const room of rooms) {
    const blockIds = getOrderedBlockIds(room);
    const ordered = getOrderedVisibleSeats(room);
    for (const seat of ordered) {
      if (!seat.isActive) continue;
      const num = seatNumbers.get(seat.id) ?? '';
      const bid = getSeatBlockId(seat);
      const bIndex = blockIds.indexOf(bid);
      const blockLabel = room.blockNames?.[bid] || (blockIds.length > 1 ? `Bloc ${bIndex + 1}` : 'Principal');
      const seatGroup = seat.groupId ? (groupMap.get(seat.groupId) || '') : '';
      const stu = assignments[seat.id];

      rows.push(
        [
          String(num),
          room.name,
          blockLabel,
          `R${seat.row + 1}`,
          `C${seat.col + 1}`,
          seat.isPmr ? 'Oui' : 'Non',
          seatGroup,
          stu?.code || '',
          stu?.lastName || '',
          stu?.firstName || '',
          stu?.group || '',
        ]
          .map(escapeCsvField)
          .join(';')
      );
    }
  }

  return '\uFEFF' + rows.join('\r\n');
};

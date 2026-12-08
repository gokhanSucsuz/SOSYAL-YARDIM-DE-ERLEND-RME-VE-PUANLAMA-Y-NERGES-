import { NextRequest, NextResponse } from 'next/server';
import connectToDatabase from '@/lib/mongodb';
import Assessment from '@/models/Assessment';
import AuditLog from '@/models/AuditLog';
import { getSession } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    await connectToDatabase();
    const { ids, groupName } = await req.json();

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: 'Geçersiz ID listesi' }, { status: 400 });
    }

    const sessionData = await getSession(req);
    const actorId = String(sessionData?.id || '').trim() || 'unknown';
    const actorName = String(sessionData?.name || '').trim() || 'unknown';
    const actorRole = String(sessionData?.role || '').trim() || 'unknown';
    const ipAddress = req.headers.get('x-forwarded-for') || 'unknown';

    // Perform batch update directly (compatible with both standalone MongoDB and replica sets)
    const updateResult = await Assessment.updateMany(
      { id: { $in: ids } },
      { $set: { managerGroup: groupName || '' } }
    );

    // Create Audit Logs non-blockingly
    try {
      const auditDocs = ids.map((id: string) => ({
        action: 'BATCH_ASSIGN_GROUP',
        actorId,
        actorName,
        actorRole,
        targetResource: 'ASSESSMENT',
        targetId: String(id),
        ipAddress,
        details: { managerGroup: groupName || '' }
      }));
      await AuditLog.insertMany(auditDocs, { ordered: false });
    } catch (auditErr) {
      console.error('AuditLog insert warning in batch group assignment:', auditErr);
    }

    return NextResponse.json({
      success: true,
      updatedCount: updateResult.modifiedCount ?? ids.length
    });
  } catch (error) {
    console.error('Error in batch assessment group assignment:', error);
    return NextResponse.json({ error: 'Toplu grup ataması başarısız oldu' }, { status: 500 });
  }
}

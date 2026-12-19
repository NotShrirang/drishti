// What the AI admin says about the open image, on the annotate screen.
//
// The boxes on the image are coloured by its results: green correct, red wrong, yellow
// not sure. A strip under the top bar says what it decided; tapping it opens this sheet.
// Admins can accept a fix, ignore a result, or take the AI's changes back here.
// Annotators can raise a ticket when they think the AI admin is wrong.

import 'package:material_ui/material_ui.dart';

import '../../app_state.dart';
import '../../data/models.dart';
import '../../main.dart';
import '../theme.dart';

/// Box colours for the AI admin's results. The same as on the web.
const aiGood = Color(0xFF22C55E), aiWrong = Color(0xFFEF4444), aiUnsure = Color(0xFFFACC15);

/// A box the AI admin has no result for, while its colours are on.
const aiNone = Color(0xFF94A3B8);

/// The AI blue, used for everything that comes from the AI admin.
const aiBlue = Color(0xFF38BDF8);

Color? aiStateColor(String state) => switch (state) {
      'good' => aiGood,
      'wrong' => aiWrong,
      'unsure' => aiUnsure,
      _ => null,
    };

/// The strip under the top bar: what the AI admin decided, and the selected box's result.
class AIStrip extends StatelessWidget {
  final AppState app;
  const AIStrip({super.key, required this.app});

  @override
  Widget build(BuildContext context) {
    final o = app.ai;
    if (o == null || app.isClassification) return const SizedBox(width: double.infinity);
    final tt = Theme.of(context).textTheme;
    final box = app.aiSelected;
    final wrong = o.boxes.where((b) => b.shownState == 'wrong').length;
    final unsure = o.boxes.where((b) => b.shownState == 'unsure').length;
    String text;
    Color dot = aiBlue;
    if (box != null) {
      text = 'Box ${box.number}: ${box.fixed != null ? 'fixed, was "${box.fixed!.from}"' : box.verdictText.isEmpty ? 'no result' : box.verdictText}'
          '${box.tag.isNotEmpty && box.fixed == null && box.tag != box.verdictText.toLowerCase() ? ', ${box.tag}' : ''}';
      dot = aiStateColor(box.shownState) ?? aiBlue;
    } else if (o.current && app.aiColours) {
      final parts = [
        if (o.tagText.isNotEmpty) o.tagText,
        if (wrong > 0) '$wrong wrong',
        if (unsure > 0) '$unsure not sure',
        if (wrong == 0 && unsure == 0 && o.decision != null) 'boxes look right',
      ];
      text = parts.join(', ');
    } else if (o.decision != null && !o.current) {
      text = '${o.tagText.isEmpty ? 'AI checked an older version' : o.tagText}. Boxes changed since.';
    } else if (o.decision != null) {
      text = '${o.tagText.isEmpty ? 'AI result' : o.tagText}. Colours hidden while you edit.';
    } else {
      text = o.tagText.isEmpty ? 'AI admin tickets' : o.tagText;
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
      child: Material(
        color: const Color(0xFF0F172A).withValues(alpha: 0.88),
        shape: StadiumBorder(side: BorderSide(color: aiBlue.withValues(alpha: 0.55))),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => showAISheet(context, app),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(14, 8, 8, 8),
            child: Row(children: [
              const Icon(Icons.auto_awesome_rounded, size: 18, color: aiBlue),
              const SizedBox(width: 8),
              Container(width: 8, height: 8, decoration: BoxDecoration(color: dot, shape: BoxShape.circle)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(text,
                    style: tt.bodyMedium!.copyWith(color: const Color(0xFFE2E8F0)), maxLines: 1, overflow: TextOverflow.ellipsis),
              ),
              if (app.aiBusy)
                const Padding(
                  padding: EdgeInsets.symmetric(horizontal: 8),
                  child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: aiBlue)),
                ),
              IconButton(
                tooltip: app.aiVisible ? 'Hide the AI colours' : 'Show the AI colours',
                visualDensity: VisualDensity.compact,
                onPressed: app.toggleAIColours,
                icon: Icon(app.aiVisible ? Icons.visibility_rounded : Icons.visibility_off_rounded,
                    size: 18, color: const Color(0xFF94A3B8)),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

Future<void> showAISheet(BuildContext context, AppState app) {
  return showModalBottomSheet(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    // Rises above the keyboard while a ticket is typed.
    builder: (ctx) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(ctx).bottom),
      child: AppScope(state: app, child: const GlassSheet(child: _AISheet())),
    ),
  );
}

class _AISheet extends StatefulWidget {
  const _AISheet();

  @override
  State<_AISheet> createState() => _AISheetState();
}

class _AISheetState extends State<_AISheet> {
  /// What a new ticket is about: a box id or a fix id. Null: no ticket form open.
  ({int? box, int? fix})? _ticket;

  /// The form sits under the selected box (true) or under the list of changes (false).
  bool _ticketUnderBox = true;
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final o = app.ai;
    if (o == null) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
        child: Text('The AI admin has nothing on this image.', style: tt.bodyLarge),
      );
    }
    final decide = o.canDecide && o.decision != null;
    final live = decide && o.current;
    final unsaved = app.dirty || app.modifiedSinceOpen;
    final box = app.aiSelected;
    final results = app.aiColours
        ? [
            for (var i = 0; i < app.boxes.length; i++)
              if (app.aiBoxOf(app.boxes[i]) case final b? when b.shownState.isNotEmpty && b.shownState != 'good') (i, b),
          ]
        : <(int, AIBox)>[];
    final fixable = o.fixable;
    final muted = tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant);

    Future<void> act(Map<String, dynamic> body, {bool boxes = false}) async {
      await app.aiAct(body, changesBoxes: boxes);
    }

    Widget section(String title) => Padding(
          padding: const EdgeInsets.only(top: 20, bottom: 8),
          child: Text(title, style: tt.titleSmall),
        );

    // Shown right under the button that opened it, so it is never off screen.
    Widget ticketForm() => Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          section('Why is the AI admin wrong here?'),
          TextField(
            controller: _reason,
            minLines: 2,
            maxLines: 5,
            autofocus: true,
            decoration: const InputDecoration(hintText: 'For example: this is a pothole, not a crack.'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          Row(children: [
            FilledButton(
              onPressed: app.aiBusy || _reason.text.trim().isEmpty
                  ? null
                  : () async {
                      final t = _ticket!;
                      if (await app.aiTicket(box: t.box, fix: t.fix, reason: _reason.text)) {
                        _reason.clear();
                        if (mounted) setState(() => _ticket = null);
                      }
                    },
              child: const Text('Send ticket'),
            ),
            const SizedBox(width: 8),
            TextButton(onPressed: () => setState(() => _ticket = null), child: const Text('Cancel')),
          ]),
        ]);

    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Row(children: [
            const Icon(Icons.auto_awesome_rounded, color: aiBlue),
            const SizedBox(width: 12),
            Expanded(child: Text('AI admin', style: tt.headlineSmall)),
            if (o.tagText.isNotEmpty) _Tag(text: o.tagText),
          ]),
          if (o.mode == 'shadow')
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('Test run: this result changed nothing yet.', style: muted),
            ),
          if (o.reason.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text(o.reason, style: tt.bodyLarge)),
          if (o.summary.isNotEmpty && o.summary != o.reason)
            Padding(padding: const EdgeInsets.only(top: 6), child: Text(o.summary, style: muted)),
          if (o.decision != null && !o.current)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text('The boxes changed after the AI admin checked this image, so its colours are not shown.',
                  style: tt.bodyMedium!.copyWith(color: cs.tertiary)),
            ),
          if (o.current && unsaved)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text('You have edits on this image. The colours come back once they are saved and the image is opened again.',
                  style: tt.bodyMedium!.copyWith(color: cs.tertiary)),
            ),
          if (app.aiColours)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Wrap(spacing: 16, runSpacing: 4, children: const [
                _Legend(color: aiGood, text: 'correct'),
                _Legend(color: aiWrong, text: 'wrong'),
                _Legend(color: aiUnsure, text: 'not sure'),
              ]),
            ),

          // ----- the selected box -----
          if (box != null) ...[
            section('Box ${box.number}: ${box.className}'),
            _BoxCard(box: box),
            if (live && box.shownState == 'wrong' && box.fixed == null || live && box.ignored)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Wrap(spacing: 8, runSpacing: 8, children: [
                  if (box.fix.isNotEmpty && !box.ignored)
                    FilledButton(
                      onPressed: app.aiBusy ? null : () => act({'action': 'fix', 'box': box.id}, boxes: true),
                      child: Text(box.fix == 'delete' ? 'Delete this box' : 'Change class to ${box.suggestedClass}'),
                    ),
                  OutlinedButton(
                    onPressed: app.aiBusy ? null : () => act({'action': box.ignored ? 'unignore' : 'ignore', 'box': box.id}),
                    child: Text(box.ignored ? 'Undo ignore' : 'Ignore, the box is fine'),
                  ),
                ]),
              ),
            if (o.canTicket && (box.shownState == 'wrong' || box.fixed != null) && _ticket == null)
              TextButton.icon(
                onPressed: () => setState(() {
                  _ticket = box.fixed != null ? (box: null, fix: box.fixed!.id) : (box: box.id, fix: null);
                  _ticketUnderBox = true;
                }),
                icon: const Icon(Icons.report_rounded),
                label: const Text('The AI admin is wrong, raise a ticket'),
              ),
            if (_ticket != null && _ticketUnderBox) ticketForm(),
          ] else if (results.isNotEmpty || (app.aiColours && o.boxes.isNotEmpty))
            Padding(padding: const EdgeInsets.only(top: 12), child: Text('Tap a box on the image to see its result.', style: muted)),

          // ----- boxes with a problem -----
          if (results.isNotEmpty) ...[
            section('Boxes to look at'),
            for (final (i, b) in results)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Container(
                  width: 14,
                  height: 14,
                  decoration: BoxDecoration(color: aiStateColor(b.shownState), borderRadius: BorderRadius.circular(3)),
                ),
                title: Text('Box ${b.number}: ${b.className}'),
                subtitle: Text([
                  b.verdictText,
                  if (b.tag.isNotEmpty && b.tag.toLowerCase() != b.verdictText.toLowerCase()) b.tag,
                ].join(', ')),
                onTap: () {
                  app.select(i);
                  Navigator.of(context).pop();
                },
              ),
          ],

          // ----- missed objects -----
          if (o.missed.isNotEmpty) ...[
            section('It thinks these have no box'),
            for (final m in o.missed) Text('${m.className}${m.where.isNotEmpty ? ': ${m.where}' : ''}', style: tt.bodyMedium),
          ],

          // ----- the whole image -----
          if (live && (fixable.isNotEmpty || o.fixes.isNotEmpty || o.applied))
            Padding(
              padding: const EdgeInsets.only(top: 20),
              child: Wrap(spacing: 8, runSpacing: 8, children: [
                if (fixable.isNotEmpty)
                  FilledButton.icon(
                    onPressed: app.aiBusy ? null : () => act({'action': 'fix_all'}, boxes: true),
                    icon: const Icon(Icons.auto_fix_high_rounded),
                    label: Text('Apply ${fixable.length} ${fixable.length == 1 ? 'fix' : 'fixes'}'),
                  ),
                if (o.fixes.isNotEmpty || o.applied)
                  OutlinedButton.icon(
                    onPressed: app.aiBusy ? null : () => act({'action': 'revert'}, boxes: true),
                    icon: const Icon(Icons.undo_rounded),
                    label: const Text('Revert AI changes here'),
                  ),
              ]),
            ),
          if (decide)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text('Verify or flag the image with the normal buttons.', style: muted),
            ),

          // ----- what the AI admin changed -----
          if (o.fixes.isNotEmpty) ...[
            section('Changed by the AI admin'),
            for (final f in o.fixes)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(children: [
                  Expanded(
                    child: Text(
                      '${f.kind == 'delete' ? 'Deleted a "${f.from}" box.' : 'Changed "${f.from}" to "${f.to}".'}'
                      '${f.note.isNotEmpty ? ' ${f.note}' : ''}',
                      style: tt.bodyMedium,
                    ),
                  ),
                  if (decide)
                    TextButton(
                      onPressed: app.aiBusy ? null : () => act({'action': 'revert_fix', 'fix': f.id}, boxes: true),
                      child: const Text('Take back'),
                    ),
                  if (o.canTicket)
                    TextButton(
                      onPressed: () => setState(() {
                        _ticket = (box: null, fix: f.id);
                        _ticketUnderBox = false;
                      }),
                      child: const Text('Ticket'),
                    ),
                ]),
              ),
          ],

          if (_ticket != null && !_ticketUnderBox) ticketForm(),

          // ----- tickets -----
          if (o.tickets.isNotEmpty) ...[
            section('Tickets'),
            for (final t in o.tickets)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text.rich(TextSpan(children: [
                  TextSpan(text: 'Ticket${t.raisedBy.isNotEmpty ? ' by ${t.raisedBy}' : ''}: ${t.statusText}\n', style: tt.titleSmall),
                  TextSpan(text: '"${t.reason}"${t.note.isNotEmpty ? ' Answer: ${t.note}' : ''}', style: tt.bodyMedium),
                ])),
              ),
            if (o.canTicket && o.tickets.any((t) => t.status == 'open')) Text('A data admin will look at your ticket.', style: muted),
          ],
        ]),
      ),
    );
  }
}

class _BoxCard extends StatelessWidget {
  final AIBox box;
  const _BoxCard({required this.box});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final tt = Theme.of(context).textTheme;
    final color = aiStateColor(box.shownState) ?? cs.outline;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        border: Border.all(color: color, width: 1.5),
        borderRadius: BorderRadius.circular(Corners.m),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(
          box.fixed != null
              ? 'Fixed: was "${box.fixed!.from}", now "${box.fixed!.to}"'
              : box.verdictText.isEmpty
                  ? 'No result for this box'
                  : box.verdictText,
          style: tt.titleSmall!.copyWith(color: box.shownState.isEmpty ? null : color),
        ),
        if (box.suggestedClass.isNotEmpty && box.fixed == null) Text('Suggested class: ${box.suggestedClass}', style: tt.bodyMedium),
        if (box.note.isNotEmpty) Text(box.note, style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
        if (box.ignored) Text('You ignored this result.', style: tt.bodyMedium!.copyWith(color: cs.onSurfaceVariant)),
      ]),
    );
  }
}

class _Tag extends StatelessWidget {
  final String text;
  const _Tag({required this.text});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [Color(0xFF38BDF8), Color(0xFF3B82F6), Color(0xFF22D3EE)]),
          borderRadius: BorderRadius.circular(16),
          boxShadow: [BoxShadow(color: aiBlue.withValues(alpha: 0.5), blurRadius: 10)],
        ),
        child: Text(text, style: Theme.of(context).textTheme.labelMedium!.copyWith(color: Colors.white)),
      );
}

class _Legend extends StatelessWidget {
  final Color color;
  final String text;
  const _Legend({required this.color, required this.text});

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 12, height: 12, decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(3))),
        const SizedBox(width: 6),
        Text(text, style: Theme.of(context).textTheme.bodyMedium),
      ]);
}

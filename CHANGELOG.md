## datasus Change Log

All notable changes to this project will be documented in this file.

### [Unreleased][unreleased]

- Compute the BPA checksum from serialized BPA-C and BPA-I records, including
  the required 1111 offset.
- Group BPA-I sheets by professional CNS and CBO, count distinct sheets, and
  reject sheet numbers above 999. Regenerated exports can have different
  record keys. Check for overlaps before re-importing existing production.
- Validate BPA headers and file consistency by default in `parseBPA()`. The
  parser returns the decoded header and computed statistics and accepts options
  for production fragments and strict CRLF validation.
- Terminate all generated lines with CRLF, including the final line.

### [v0.1.0] - 2018-01-01

- XXXXXXX



[unreleased]: https://github.com/blikblum/datasus/compare/v0.1.0...HEAD
[v0.1.0]: https://github.com/blikblum/datasus/compare/v0.0.1...v0.1.0
